import { expect, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

export interface InstrumentData {
  serialNumber: string;
  purchaseDate: string;
  warrantyYears: string;
  distributorOptionIndex?: number;
}

export type InstrumentSortOption = 'Default' | 'Health Level' | 'Serial Number' | 'Battery Level' | 'Last Sync';
export type InstrumentTypeFilter = 'All' | 'RetroSign GRX' | 'LTL3500';
export type InstrumentStatSticker = 'Instruments' | 'Critical' | 'Warning' | 'Healthy' | 'Sync Pending';

// CSS class suffix for each summary "sticker" tile above the grid
// (.stat-card.<class>), used both to locate it and to build its count.
const STAT_CARD_CLASS: Record<InstrumentStatSticker, string> = {
  Instruments: 'total-card',
  Critical: 'critical-card',
  Warning: 'warning-card',
  Healthy: 'healthy-card',
  'Sync Pending': 'awaiting-sync-card',
};

export class InstrumentsPage {
  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-instruments').click();

    // The grid AND the summary "sticker" stat counts (Critical/Warning/...)
    // are both populated from this one list call; the stat cards render
    // with a 0 placeholder until it resolves (~1s). Without waiting for
    // it, a read right after open() (e.g. getStatCount()) reliably catches
    // that placeholder instead of the real numbers.
    const instrumentsLoaded = this.page.waitForResponse(
      (response) => /\/Instruments\?/.test(response.url()) && response.ok()
    );
    await this.page.locator('#sb-submenu-instrument').click();
    await instrumentsLoaded;
  }

  /**
   * Opens the Instruments page via a direct sidebar link — how
   * Distributor, Contractor and Operator reach it (the Engineer's sidebar
   * uses a two-step expandable menu instead, handled by open()). Waits for
   * the same list call open() waits for, so a getStatCount() read right
   * after this doesn't catch the 0 placeholder the stat cards render with
   * before that call resolves.
   */
  async openViaDirectLink() {
    const instrumentsLoaded = this.page.waitForResponse(
      (response) => /\/Instruments\?/.test(response.url()) && response.ok()
    );
    await this.page.goto('/', { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('link', { name: 'Instruments', exact: true }).click();
    await expect(this.page).toHaveURL(/\/instrument(?:$|[/?])/);
    await instrumentsLoaded;
  }

  async createInstrument(data: InstrumentData) {
    await this.page.getByRole('button', { name: 'ADD NEW INSTRUMENTS' }).click();

    await this.page.locator('#txt-serialNumber').fill(data.serialNumber);
    await this.page.locator('#txt-purchaseDate').fill(data.purchaseDate);

    const warrantyDropdown = this.page.locator('#sel-warrantyDuration');
    await warrantyDropdown.scrollIntoViewIfNeeded();
    await warrantyDropdown.click();
    await this.page.locator('mat-option', { hasText: data.warrantyYears }).click();

    await this.page.getByRole('button', { name: 'SAVE' }).click();

    const message = await captureSnackbar(this.page);
    if (message.includes('deleted instrument record')) {
      await this.page.locator('#btn-create-new').click();
      await captureSnackbar(this.page);
    }

    if (message.includes('already exists')) {
      await this.page.getByRole('button', { name: 'CANCEL' }).click();
    }
  }

  async search(serialNumber: string) {
    await this.page.getByPlaceholder('Search').fill(serialNumber);
    const instrumentSerial = this.page.locator('#instrument-grid-first-card-serial');
    await expect(instrumentSerial).toHaveText(serialNumber);
  }

  async openActions() {
    await this.page
      .locator('button', { has: this.page.locator('mat-icon', { hasText: 'more_horiz' }) })
      .first()
      .click();
  }

async edit(optionIndex = 2) {
  // Retry opening the row menu + Edit until the dialog actually appears —
  // same click-vs-re-render race proven live elsewhere in this app
  // (ReportsPage.shareReport()), applied here the same way.
  const editDialog = this.page.locator('[role="dialog"]').last();
  await actionUntilVisible(
    async () => {
      await this.openActions();
      await this.page.getByRole('menuitem', { name: 'Edit' }).click().catch(() => {});
    },
    editDialog,
    { description: 'Edit dialog' }
  );

  const distributorDropdown = editDialog.locator('#sel-distributorId');
  await expect(distributorDropdown).toBeVisible();
  await distributorDropdown.locator('.mat-mdc-select-trigger').click();

  const distributorOptions = this.page.locator('mat-option:visible');
  await expect(distributorOptions.first()).toBeVisible();
  await distributorOptions.nth(optionIndex).click();

  await this.page.getByRole('button', { name: 'Update' }).click();

  await captureSnackbar(this.page);
}

  async delete() {
    // Retry opening the row menu + Delete until the confirm dialog's own
    // "Delete" button actually appears — same reasoning as edit() above.
    const confirmButton = this.page.getByRole('button', { name: 'Delete' });
    await actionUntilVisible(
      async () => {
        await this.openActions();
        await this.page.getByRole('menuitem', { name: 'Delete' }).click().catch(() => {});
      },
      confirmButton,
      { description: 'Delete confirmation' }
    );
    await confirmButton.click();

    await captureSnackbar(this.page);
  }

  /**
   * Changes the "Sort By" dropdown above the grid (Default / Health Level /
   * Serial Number / Battery Level / Last Sync).
   */
  async sortBy(option: InstrumentSortOption) {
    await this.page.locator('#instrument-sort-by').click();
    await this.page.getByRole('option', { name: option, exact: true }).click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  /** Serial numbers of every instrument card currently visible in the grid. */
  async getVisibleSerialNumbers(): Promise<string[]> {
    const titles = await this.page.locator('.instrument-card .card-title').allTextContents();
    return titles.map((t) => t.replace('SN:', '').trim());
  }

  /** Instrument-type label (e.g. "LTL3500") of every visible card. */
  async getInstrumentModels(): Promise<string[]> {
    return this.page.locator('.instrument-card .card-model').allTextContents();
  }

  private filterToggle() {
    return this.page.locator('summary.btn-filter');
  }

  private async closeFilterPanel() {
    await this.filterToggle().click();
    await expect(this.page.locator('#btn-submit-filters')).toBeHidden();
  }

  /**
   * Opens the "Filter" panel, sets "Instrument Type" to `type`, and
   * applies it. Shares the same filter-bar component as report templates:
   * Apply does not close the panel (a native <details> left open="" would
   * otherwise sit on top of the grid and intercept clicks), so this closes
   * it explicitly afterwards.
   */
  async filterByInstrumentType(type: InstrumentTypeFilter) {
    await this.filterToggle().click();

    const typeSelect = this.page.locator('#instrumentType');
    await typeSelect.click();
    await this.page.getByRole('option', { name: type, exact: true }).click();

    await this.page.locator('#btn-submit-filters').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});

    await this.closeFilterPanel();

    // The grid can clear and re-render in two steps after Apply (the same
    // trailing-refresh race already seen elsewhere in this app), so a
    // one-shot read right after networkidle can catch it mid-refresh and
    // see zero cards. Wait for the first card to actually show the applied
    // type before returning, instead of trusting networkidle alone.
    if (type !== 'All') {
      await expect(this.page.locator('.instrument-card .card-model').first()).toHaveText(type, {
        timeout: 15_000,
      });
    }
  }

  private statCard(sticker: InstrumentStatSticker) {
    return this.page.locator(`.stat-card.${STAT_CARD_CLASS[sticker]}`);
  }

  /** Current count shown on a summary sticker tile, e.g. the "4" in "4 Critical". */
  async getStatCount(sticker: InstrumentStatSticker): Promise<number> {
    const readOnce = async () => {
      const text = await this.statCard(sticker).innerText();
      const match = text.match(/\d+/);
      return match ? parseInt(match[0], 10) : NaN;
    };

    let value = await readOnce();

    // Only the "Instruments" total is retried on a 0 read: Critical /
    // Warning / Healthy / Sync Pending can legitimately be 0, but a
    // literal 0 total essentially never happens in this environment
    // (there are always several real instruments present). open() /
    // openViaDirectLink() already wait for the list API response that
    // populates these cards, but the DOM can still repaint a beat after
    // that response resolves, so a read right on the edge of that can
    // still catch the 0 placeholder — retry a few times before trusting it.
    if (sticker === 'Instruments') {
      for (let attempt = 0; attempt < 5 && value === 0; attempt++) {
        await this.page.waitForTimeout(300);
        value = await readOnce();
      }
    }

    return value;
  }

  /**
   * Clicks a summary "sticker" tile (Instruments / Critical / Warning /
   * Healthy / Sync Pending) to toggle it as a quick filter on the grid
   * below (independent of the Filter panel's own Status dropdown).
   * Returns whether it ended up active.
   */
  async toggleStatSticker(sticker: InstrumentStatSticker): Promise<boolean> {
    const card = this.statCard(sticker);

    // Same reasoning as open(): wait for the actual list call that
    // recomputes the grid and stat counts, not just networkidle, so a
    // read right after this call doesn't catch a mid-refresh placeholder.
    const instrumentsLoaded = this.page.waitForResponse(
      (response) => /\/Instruments\?/.test(response.url()) && response.ok()
    );
    await card.click();
    await instrumentsLoaded;

    const classAttr = (await card.getAttribute('class')) ?? '';
    return classAttr.includes('stat-card--active');
  }

  /**
   * Clicks the first instrument card (its title area, avoiding the "..."
   * actions menu) and confirms the instrument-details page loads with
   * data matching that card: correct URL, breadcrumb, serial number, and
   * each of the Calibration / Battery / Disk Storage / Warranty / Features
   * sections rendered.
   */
  async openFirstInstrumentDetails(): Promise<string> {
    const firstCard = this.page.locator('.instrument-card').first();
    const serialNumber = (await firstCard.locator('.card-title').innerText()).replace('SN:', '').trim();

    await firstCard.locator('.card-title').click();

    await expect(this.page).toHaveURL(/\/instrument-details/);
    await expect(this.page.locator('app-instrument-details .instrument-details-container')).toBeVisible({
      timeout: 20_000,
    });
    await expect(this.page.locator('.instrument-details__breadcrumb')).toBeVisible();

    const serialHeading = this.page.locator('.serial-number');
    await expect(serialHeading).toBeVisible();
    await expect(serialHeading).toHaveText(`Serial Number : ${serialNumber}`);

    const sectionTitles = this.page.locator('.health-card-title');
    for (const section of ['Calibration', 'Battery', 'Disk Storage', 'Warranty']) {
      await expect(sectionTitles.filter({ hasText: section })).toBeVisible();
    }
    await expect(this.page.getByText('Features').first()).toBeVisible();

    return serialNumber;
  }
}
