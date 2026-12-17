import { expect, Locator, Page } from '@playwright/test';
import { retryStep } from './retry';

/**
 * The dashboard is built from a handful of `h2.title` sections (FT Users /
 * Users / Organizations / Instruments / ...), each containing one or more
 * `.card` tiles with a big `.value` number. Which sections exist depends on
 * the logged-in role:
 *  - Engineer:    FT Users, Organizations, Measurements, Instruments
 *  - Distributor: Users, Organizations, Instruments
 *  - Contractor:  Users, Measurements, Total templates & series, Instruments
 *  - Operator:    Measurements, Total templates & series, Instruments
 *  - Supporter:   Organizations, Instruments
 *  - Salesperson: Organizations, Instruments
 *
 * This page object only covers the plain `.card` sections (Users/FT Users,
 * Organizations, Instruments) since those are the ones with an equivalent
 * "specific page" to cross-check against. Measurements / templates & series
 * use a different DOM shape and aren't modeled here.
 */
export type DashboardSectionName = 'FT Users' | 'Users' | 'Organizations' | 'Instruments';

export class DashboardPage {
  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/dashboard');
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await expect(this.page.locator('app-dashboard')).toBeVisible();
  }

  /**
   * The dashboard shows a "Last Updated" timestamp and only refreshes its
   * numbers when asked, so a stale page can legitimately disagree with the
   * live numbers on a specific page. Always refresh right before reading a
   * value that will be compared elsewhere.
   */
  async refresh() {
    await this.page.locator('.dashboard-refresh-button').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
    // The cards repaint a beat after the network call settles.
    await this.page.waitForTimeout(500);
  }

  private section(name: DashboardSectionName): Locator {
    return this.page
      .locator('div.dashboard-stats')
      .filter({ has: this.page.locator('h2.title', { hasText: name }) });
  }

  async hasSection(name: DashboardSectionName): Promise<boolean> {
    return (await this.section(name).count()) > 0;
  }

  private statCard(section: DashboardSectionName, cardLabel: string): Locator {
    return this.section(section).locator('.card').filter({ hasText: cardLabel });
  }

  /**
   * Reads the big number off a dashboard stat card, e.g.
   *   getStatValue('FT Users', 'TOTAL ENGINEERS')
   *   getStatValue('Instruments', 'Total GRX')
   * `cardLabel` is matched against the card's visible text, so pass it
   * exactly as displayed (the app is inconsistent about casing between
   * cards, e.g. "TOTAL ENGINEERS" vs "Total GRX").
   */
  async getStatValue(section: DashboardSectionName, cardLabel: string): Promise<number> {
    const card = this.statCard(section, cardLabel);
    await expect(card).toBeVisible({ timeout: 10_000 });

    // The card's number can briefly repaint as empty/non-numeric right
    // after refresh() before the API response lands — retry the read a
    // few times before treating a non-numeric value as a real failure,
    // rather than failing on what's usually just a one-beat race.
    return retryStep(
      async () => {
        const text = await card.locator('.value').first().innerText();
        const value = parseInt(text.trim(), 10);
        if (Number.isNaN(value)) {
          throw new Error(
            `Dashboard card "${cardLabel}" in section "${section}" did not contain a numeric value (got "${text}").`
          );
        }
        return value;
      },
      { attempts: 5, delayMs: 300, description: `dashboard card "${cardLabel}"` }
    );
  }
}
