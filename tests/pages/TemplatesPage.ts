import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

/*export interface TemplateData {
  name: string;
  singleShot?: boolean;   // defaults ON in the UI
  passFailCheck?: boolean; // defaults OFF
  takePicture?: boolean;   // defaults OFF
  instruments?: string[];  // optional multi-select assignment
} */
export interface TemplateData {
  name: string;
  toggles?: Record<string, boolean>; // keyed by the toggle's visible label, e.g. { 'Single Shot': true } or { 'Auto Macro Picture': true }
  instruments?: string[];
}

export type InstrumentType = 'RetroSign GRX' | 'LTL3500';

export class TemplatesPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}


async open(instrumentType: InstrumentType) {
  // Relative — resolves against baseURL (test vs dev, see tests/config/environments.ts); a hardcoded domain here would ignore TEST_ENV.
  await this.page.goto('/');

  const templatesMenu = this.page.locator('#sb-menu-templates');
  const isExpanded = (await templatesMenu.getAttribute('aria-expanded')) === 'true'
    || (await templatesMenu.locator('.mat-expansion-panel-header').getAttribute('aria-expanded')) === 'true';
  if (!isExpanded) {
    await templatesMenu.locator('.mat-expansion-panel-header').click();
  }

  await this.page.getByRole('link', { name: instrumentType, exact: true }).click({ force: true });

  const pageTitle = this.page.locator('.page-title').filter({ hasText: instrumentType });
  await expect(pageTitle).toBeVisible({ timeout: 20_000 });

  // Let the page fully settle (grid data, field config, etc.)
  // before any dialog is opened from it
  await this.page.waitForLoadState('networkidle').catch(() => {});
}

async createTemplate(data: TemplateData) {
  // Retry the trigger click until the dialog actually appears — same
  // click-vs-re-render race proven live elsewhere in this app.
  const dialog = this.page.locator('mat-dialog-container').last();
  await actionUntilVisible(
    () => this.page.locator('#btn-add-new-template').click(),
    dialog,
    { description: 'Add Template dialog' }
  );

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

  const saveButton = dialog.locator('#btn-submit-template-form');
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

  async searchTemplate(name: string) {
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

  private async openFirstTemplateActions() {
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
        await this.openFirstTemplateActions();
        await menuItem.click({ timeout: 5_000 }).catch(() => {});
      },
      dialog,
      { description }
    );
  }

async deleteTemplate(name: string) {
  await this.searchTemplate(name);

  await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');

  const confirmDialog = this.page.locator('mat-dialog-container').last();
  await confirmDialog.waitFor({ state: 'visible' });

  await this.page.locator('#btn-delete-template').click();

  this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
  expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delete');
  return this.lastSnackbarMessage;
}
}