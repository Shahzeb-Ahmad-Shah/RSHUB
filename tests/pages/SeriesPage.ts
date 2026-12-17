import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

export interface SeriesData {
  name: string;
  toggles?: Record<string, boolean>;
  instruments?: string[];
}

export type InstrumentType = 'RetroSign GRX' | 'LTL3500';

export class SeriesPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open(instrumentType: InstrumentType) {
    // Relative — resolves against baseURL (test vs dev, see tests/config/environments.ts); a hardcoded domain here would ignore TEST_ENV.
    await this.page.goto('/');

    const seriesMenu = this.page.locator('#sb-menu-series');
    const isExpanded = (await seriesMenu.getAttribute('aria-expanded')) === 'true'
      || (await seriesMenu.locator('.mat-expansion-panel-header').getAttribute('aria-expanded')) === 'true';
    if (!isExpanded) {
      await seriesMenu.locator('.mat-expansion-panel-header').click();
    }

    await this.page.getByRole('link', { name: instrumentType, exact: true }).click({ force: true });

    const pageTitle = this.page.locator('.page-title').filter({ hasText: instrumentType });
    await expect(pageTitle).toBeVisible({ timeout: 20_000 });

    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async createSeries(data: SeriesData) {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    // GUESS: button id/label — confirm against real "ADD NEW SERIES" markup
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.locator('#btn-add-new-series').click(),
      dialog,
      { description: 'Add Series dialog' }
    );

    // GUESS: Name field id — Templates used a static `#name`; Series may differ
    const nameInput = dialog.locator('#name');
    await nameInput.waitFor({ state: 'visible', timeout: 20_000 });
    await expect(nameInput).toBeEditable();

    await nameInput.fill(data.name);

    if (data.toggles) {
      for (const [label, shouldBeOn] of Object.entries(data.toggles)) {
        await this.setToggle(dialog, label, shouldBeOn);
      }
    }

    if (data.instruments?.length) {
      const instrumentSelect = dialog.locator('[data-testid="select-link-instruments"]');
      await instrumentSelect.waitFor({ state: 'visible' });
      await instrumentSelect.click();
      for (const instrument of data.instruments) {
        await this.page.getByRole('option', { name: instrument, exact: true }).click();
      }
      await this.page.keyboard.press('Escape');
    }

    // GUESS: Save button id
    const saveButton = dialog.locator('#btn-submit-series-form');
    await expect(saveButton).toBeEnabled();
    await saveButton.click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  private async setToggle(dialog: ReturnType<Page['locator']>, label: string, shouldBeOn: boolean) {
    const toggle = dialog.locator('mat-slide-toggle').filter({ hasText: label });
    await toggle.waitFor({ state: 'visible' });

    const button = toggle.locator('button[role="switch"]');
    const isChecked = (await button.getAttribute('aria-checked')) === 'true';
    if (isChecked !== shouldBeOn) {
      await button.click();
    }
  }

  async searchSeries(name: string) {
    // Not a hasText match against the row's own text — this app's tables
    // truncate a long name in the DOM with a literal "..." (confirmed
    // live, see ReportTemplatesPage.searchTemplate()), so matching the
    // row by the full name can fail even though the search box's own
    // filtering is instant and correct. Trust the search.
    await this.page.getByPlaceholder('Search').fill(name);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    const row = this.page.locator('tbody tr').first();
    await expect(row).toBeVisible({ timeout: 10_000 });
  }

  private async openFirstSeriesActions() {
    const row = this.page.locator('tbody tr').first();
    await row.waitFor({ state: 'visible' });
    await row.locator('i.menu-dots[data-bs-toggle="dropdown"]').click();
    return row;
  }

  // The row action dropdown is rebuilt by Angular shortly after it opens (a
  // background refresh re-renders the row), which can detach the menu item
  // out from under an in-flight click ("element was detached from the DOM").
  // Re-open the menu and retry rather than fighting a single stale reference.
  private async clickRowMenuItem(menuItem: Locator, description: string) {
    // Also confirms the resulting dialog actually appears, not just that
    // the click didn't throw — confirmed live elsewhere in this app
    // (ReportsPage.shareReport()) that a click can silently miss (no
    // exception, nothing opens) when it lands right as the row re-renders.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      async () => {
        await this.openFirstSeriesActions();
        await menuItem.click({ timeout: 5_000 }).catch(() => {});
      },
      dialog,
      { description }
    );
  }

  async deleteSeries(name: string) {
    await this.searchSeries(name);

    // GUESS: delete menu item id — same shared component pattern as other pages
    await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');

    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await confirmDialog.waitFor({ state: 'visible' });

    // GUESS: confirm delete button id, following the Templates pattern
    await this.page.locator('#btn-delete-series').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delete');
    return this.lastSnackbarMessage;
  }
}