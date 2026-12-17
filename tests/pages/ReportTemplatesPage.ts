import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

export type ReportInstrumentType = 'RetroSign GRX' | 'LTL3500';

// How each instrument type is spelled in the sidebar element ids
// (#sb-menu-reports-type-<id>, #sb-submenu-report-template-<id>)
const INSTRUMENT_TYPE_IDS: Record<ReportInstrumentType, string> = {
  'RetroSign GRX': 'retro-sign-grx',
  'LTL3500': 'LTL3500',
};

export class ReportTemplatesPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open(instrumentType: ReportInstrumentType) {
    // Relative — resolves against baseURL (test vs dev, see tests/config/environments.ts); a hardcoded domain here would ignore TEST_ENV.
    await this.page.goto('/');

    // Sidebar: Reports (top level) > <instrument type> (nested) > Report templates
    // NOTE: #sb-menu-reports-parent wraps the whole Reports subtree, including
    // the nested instrument-type panels' own headers — so `.mat-expansion-panel-header`
    // matches 3 elements (Reports' own header + each instrument type's header)
    // unless scoped to `.first()`, which is always the outer/own header.
    const reportsMenu = this.page.locator('#sb-menu-reports-parent');
    const reportsHeader = reportsMenu.locator('.mat-expansion-panel-header').first();
    const reportsExpanded = (await reportsHeader.getAttribute('aria-expanded')) === 'true';
    if (!reportsExpanded) {
      await reportsHeader.click();
    }

    const typeId = INSTRUMENT_TYPE_IDS[instrumentType];
    const typeMenu = this.page.locator(`#sb-menu-reports-type-${typeId}`);
    const typeHeader = typeMenu.locator('.mat-expansion-panel-header').first();
    const typeExpanded = (await typeHeader.getAttribute('aria-expanded')) === 'true';
    if (!typeExpanded) {
      await typeHeader.click();
    }

    await this.page.locator(`#sb-submenu-report-template-${typeId}`).click();

    const pageTitle = this.page.locator('.page-title').filter({ hasText: instrumentType });
    await expect(pageTitle).toBeVisible({ timeout: 20_000 });
    // Best-effort settle only — see ReportsPage.approveReport()'s comment:
    // this app can keep making background requests that prevent
    // networkidle from ever firing, so a hard wait on it isn't safe.
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  /**
   * Clicks "Create New", uploads a .docx template (must contain {{field.X}}
   * placeholders), maps every discovered field to `dataSource` (e.g.
   * "Measurement Time") in the "Data source" dropdown, then saves.
   */
  async uploadTemplate(filePath: string, dataSource = 'Measurement Time') {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.locator('#btn-create-new-report-template').click(),
      dialog,
      { description: 'Create new report template dialog' }
    );

    const fileInput = dialog.locator('input.file-input');
    await fileInput.setInputFiles(filePath);

    // A valid upload immediately shows an info toast ("Found N placeholder
    // field(s) in your template."). Consume it here so the later wait for
    // the "Template saved" toast (after clicking Save) doesn't pick up this
    // earlier, unrelated message instead.
    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);

    // The dialog swaps to a field-mapping view once the file passes
    // validation: one row per {{field.X}} placeholder found in the document.
    const fieldInputs = dialog.locator('.field-name-input');
    await expect(fieldInputs.first()).toBeVisible({ timeout: 20_000 });
    const fieldCount = await fieldInputs.count();

    for (let i = 0; i < fieldCount; i++) {
      // The row's "Data source" <mat-select> is the first one that follows
      // this field's name input in document order.
      const dataSourceSelect = fieldInputs.nth(i).locator('xpath=following::mat-select[1]');
      await dataSourceSelect.click();
      await this.page.getByRole('option', { name: dataSource, exact: true }).click();
    }

    await expect(dialog.getByText(`${fieldCount} of ${fieldCount} fields mapped`)).toBeVisible();

    const saveButton = dialog.getByRole('button', { name: 'Save' });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  async searchTemplate(name: string) {
    // NOT a hasText match against the row's own text — confirmed live via
    // a failed run's saved accessibility snapshot (test-results/.../
    // error-context.md): this table truncates a long template name in the
    // DOM with a literal "..." (not just a CSS clip), so a `hasText: name`
    // match against our deliberately long, unique generated names
    // (report-template-<timestamp>-<random>.docx) can never succeed past
    // the truncation point — even though the search box's own filtering
    // is instant and correct every time (the page title still reports the
    // expected "(1)" result in that same snapshot). Trust the search
    // itself instead of re-matching the row's possibly-truncated text.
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

  /**
   * Opens the first row's action menu and clicks `menuItem` inside it,
   * retrying if the table re-renders and detaches the menu mid-click (the
   * table can re-render once more even after searchTemplate() settles).
   */
  private async clickRowMenuItem(menuItem: Locator, description: string) {
    let opened = false;
    let lastError: unknown;
    for (let attempt = 0; attempt < 3 && !opened; attempt++) {
      await this.openFirstTemplateActions();
      try {
        await menuItem.click({ timeout: 5_000 });
        opened = true;
      } catch (error) {
        lastError = error;
      }
    }
    if (!opened) {
      throw lastError ?? new Error(`Could not open the "${description}" menu item.`);
    }
  }

  /**
   * Opens "Edit" on the template matching `name` and re-saves it. Edit
   * reuses the same field-mapping view as uploadTemplate(), pre-loaded
   * with the template's existing name and field mappings (a brief loading
   * shimmer shows while that data is fetched).
   */
  async editTemplate(name: string) {
    await this.searchTemplate(name);
    await this.clickRowMenuItem(this.page.locator('#btn-edit-menui'), 'Edit');

    const dialog = this.page.locator('mat-dialog-container').last();
    await dialog.waitFor({ state: 'visible' });

    const nameInput = dialog.getByPlaceholder('Enter a name for this template');
    await expect(nameInput).toBeVisible({ timeout: 20_000 });
    await expect(nameInput).toHaveValue(name);

    const saveButton = dialog.getByRole('button', { name: 'Save' });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('updated');
    return this.lastSnackbarMessage;
  }

  /**
   * Downloads the template matching `name` via the row's "Download"
   * action, confirming both the triggered browser download and the info
   * toast ("Your template will be downloaded shortly.").
   */
  async downloadTemplate(name: string) {
    await this.searchTemplate(name);

    const downloadPromise = this.page.waitForEvent('download', { timeout: 15_000 });
    await this.clickRowMenuItem(this.page.locator('#btn-download-report-template-menui'), 'Download');
    const download = await downloadPromise;

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('download');
    return { message: this.lastSnackbarMessage, filename: download.suggestedFilename() };
  }

  async deleteTemplate(name: string) {
    await this.searchTemplate(name);
    await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');

    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await confirmDialog.waitFor({ state: 'visible' });

    await this.page.locator('#btn-delete-report-template').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delet');
    return this.lastSnackbarMessage;
  }

  /**
   * Opens the "Filter" panel, sets Status to "Deleted", and applies it so
   * the table lists soft-deleted templates.
   */
  private async filterByDeletedStatus() {
    const filterToggle = this.page.locator('summary.btn-filter');
    await filterToggle.click();

    const statusSelect = this.page.locator('#status');
    await statusSelect.click();
    await this.page.getByRole('option', { name: 'Deleted', exact: true }).click();

    await this.page.locator('#btn-submit-filters').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});

    // Clicking Apply does NOT close the filter panel (it's a native
    // <details>/<summary> element that stays open="" after submit). Left
    // open, its subtree sits on top of the table and intercepts clicks
    // meant for row action menus below it, so collapse it explicitly.
    await filterToggle.click();
    await expect(this.page.locator('#btn-submit-filters')).toBeHidden();
  }

  /**
   * Permanently (hard) deletes a template that was previously soft-deleted
   * via deleteTemplate(): applies the "Deleted" status filter, finds the
   * template by name, and confirms the "Delete Permanently" dialog.
   */
  async permanentlyDeleteTemplate(name: string) {
    await this.filterByDeletedStatus();
    await this.searchTemplate(name);
    await this.clickRowMenuItem(
      this.page.locator('#btn-hard-delete-report-template-menui'),
      'Delete Permanently'
    );

    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await confirmDialog.waitFor({ state: 'visible' });

    // The soft-delete step's toast and this hard-delete confirmation toast
    // both read "Successfully deleted" — identical text. captureSnackbar's
    // "differs from the previous message" check can never be satisfied by
    // an identical string, so it would wait out the full timeout and fail
    // even though a new toast did appear. Toasts here auto-dismiss after a
    // few seconds; make sure any leftover one has cleared before triggering
    // this action, then capture with no previous message so the next toast
    // is accepted unconditionally instead of being compared against it.
    await expect(this.page.locator('.mat-mdc-snack-bar-label').last()).toBeHidden({ timeout: 15_000 });

    await this.page.locator('#btn-permanently-delete-report-template').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delet');
    return this.lastSnackbarMessage;
  }
}
