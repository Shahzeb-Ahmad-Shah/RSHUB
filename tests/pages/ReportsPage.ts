import { expect, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';
import { ReportInstrumentType } from './ReportTemplatesPage';

// Same sidebar element-id spelling as ReportTemplatesPage
// (#sb-menu-reports-type-<id>), but for the "All Reports" submenu item
// instead of "Report templates" (#sb-submenu-reports-<id>).
const INSTRUMENT_TYPE_IDS: Record<ReportInstrumentType, string> = {
  'RetroSign GRX': 'retro-sign-grx',
  'LTL3500': 'LTL3500',
};

export interface CreateReportOptions {
  /** Must match a template's visible name exactly as listed in the "Select a template" dropdown. */
  templateName: string;
  /** Matched as a substring, since each series option's accessible name also includes its measurement count / updated date. */
  seriesName: string;
  /** Maps a manual (non-template-mapped) field's label — e.g. "Operator Name" — to the value to fill in. */
  manualFields?: Record<string, string>;
  reportName: string;
}

/**
 * The Reports > <instrument type> > All Reports page: create a report from
 * an existing report template + data series, then approve/delete it from
 * its own detail page. Sibling to ReportTemplatesPage, which manages the
 * templates themselves.
 */
export class ReportsPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open(instrumentType: ReportInstrumentType) {
    // Relative — resolves against baseURL (test vs dev, see tests/config/environments.ts); a hardcoded domain here would ignore TEST_ENV.
    await this.page.goto('/');

    // Sidebar: Reports (top level) > <instrument type> (nested) > All Reports.
    // Same expand-if-collapsed dance as ReportTemplatesPage.open() — see its
    // comment for why `.mat-expansion-panel-header` needs `.first()`.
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

    await this.page.locator(`#sb-submenu-reports-${typeId}`).click();

    const pageTitle = this.page.locator('.page-title').filter({ hasText: instrumentType });
    await expect(pageTitle).toBeVisible({ timeout: 20_000 });
    // Best-effort settle only — see approveReport()'s comment: this app can
    // keep making background requests that prevent networkidle from ever
    // firing, so a hard wait on it is not safe to block on.
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  /**
   * Runs the "Create new report" 4-step wizard (Report Template > Series >
   * Manual Inputs > Generate) and returns the confirmation snackbar
   * ("Report created successfully.").
   */
  async createReport(options: CreateReportOptions): Promise<string> {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.locator('#btn-create-new-report').click(),
      dialog,
      { description: 'Create new report dialog' }
    );

    // Step 1: Report Template. A single-select mat-select — it closes on
    // its own once an option is clicked, unlike the Series step below.
    await dialog.getByLabel('Select a template').click();
    await this.page.getByRole('option', { name: options.templateName, exact: false }).click();
    await dialog.getByRole('button', { name: 'NEXT' }).click();

    // Step 2: Series. A multi-select mat-select (checkboxes) that stays
    // open after a click, so close it explicitly before the Next button
    // underneath it can be clicked. Clicking the dialog title behind it
    // was tried first but fails under real pointer semantics — the
    // dropdown's own cdk-overlay-backdrop (a click-outside-to-close
    // catcher) still sits on top and intercepts that click, timing out.
    // Escape is the standard, pointer-independent way to dismiss a CDK
    // overlay panel, and — unlike clicking Reset or the backdrop's own
    // area at the wrong coordinates — it's guaranteed not to disturb the
    // selection already made.
    await dialog.getByLabel('Select series').click();
    await this.page.getByRole('option').filter({ hasText: options.seriesName }).first().click();
    await this.page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'NEXT' }).click();

    // Step 3: Manual Inputs — one text field per non-template-mapped field
    // (e.g. "Operator Name" for the shared report-template.docx fixture).
    for (const [label, value] of Object.entries(options.manualFields ?? {})) {
      await dialog.getByLabel(label).fill(value);
    }
    await dialog.getByRole('button', { name: 'NEXT' }).click();

    // Step 4: Generate report
    await dialog.getByPlaceholder('Enter a name for your report').fill(options.reportName);
    await dialog.getByRole('button', { name: 'GENERATE REPORT' }).click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  private async searchReport(name: string) {
    // Not a hasText match against the row's own text — see
    // ReportTemplatesPage.searchTemplate()'s comment: this app's tables
    // truncate a long name in the DOM with a literal "...", so matching
    // the row by the full generated name can fail even though the search
    // box's own filtering is instant and correct. Trust the search.
    await this.page.getByPlaceholder('Search').fill(name);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    const row = this.page.locator('tbody tr').first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    return row;
  }

  /** Searches for the report by name and opens its detail page. */
  async openReport(name: string) {
    const row = await this.searchReport(name);
    await row.locator('td.cdk-column-name').click();
    await expect(this.page.getByRole('button', { name: 'SKIP & APPROVE' })).toBeVisible({ timeout: 20_000 });
  }

  /**
   * Approves the currently-open report (its detail page) via "Skip &
   * Approve" — bypassing internal reviewers, the same way a lone
   * contractor with no one else to review the report would — and confirms
   * the follow-up "Approve without reviewers?" dialog. Returns the
   * confirmation snackbar ("Report approved.").
   */
  async approveReport(): Promise<string> {
    await this.page.getByRole('button', { name: 'SKIP & APPROVE' }).click();

    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await confirmDialog.waitFor({ state: 'visible' });
    await this.page.locator('#btn-skip-approve-confirm').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('approved');

    // The detail page re-renders its status/actions area right after
    // approval (status badge, "Version Locked" timestamp, the reviewers
    // section disappearing). A first attempt at settling this with
    // waitForLoadState('networkidle') hung well past 30s in a live run:
    // this app appears to keep making background requests after approval
    // (most likely a lock/status poll) that never leave a long enough gap
    // for "idle" to fire, so don't depend on network idle at all here.
    // Wait for a concrete UI signal instead — the SHARE button re-attached
    // and stable — and let shareReport()'s own retry handle any remaining
    // click/re-render race.
    await expect(this.page.getByRole('button', { name: 'SHARE' })).toBeVisible({ timeout: 15_000 });

    return this.lastSnackbarMessage;
  }

  /**
   * Shares the currently-open report to an external email address via the
   * detail page's "SHARE" button (the "Share file" dialog's "Share to
   * external (email)" field — the "Or Authority(s)" alternative below it
   * is a separate, in-app sharing path this method doesn't use). Returns
   * the confirmation snackbar ("Report shared successfully.").
   */
  async shareReport(email: string): Promise<string> {
    // Confirmed live: the SHARE click can silently miss (the dialog never
    // opens) right after approval, most likely because the detail page's
    // button gets swapped out mid re-render just as the click fires.
    // Retry the click itself rather than waiting longer beforehand — the
    // same pattern ReportTemplatesPage.clickRowMenuItem() already uses for
    // an equivalent click-vs-re-render race.
    const dialog = this.page.locator('mat-dialog-container').last();
    let opened = false;
    for (let attempt = 0; attempt < 3 && !opened; attempt++) {
      await this.page.getByRole('button', { name: 'SHARE' }).click();
      opened = await dialog
        .waitFor({ state: 'visible', timeout: 5_000 })
        .then(() => true)
        .catch(() => false);
    }
    if (!opened) {
      throw new Error('"Share file" dialog did not open after 3 attempts.');
    }

    await dialog.getByLabel('Share to external (email)').fill(email);
    await dialog.getByRole('button', { name: 'SHARE' }).click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('shared');
    return this.lastSnackbarMessage;
  }

  /**
   * Deletes the currently-open report from its detail page (its own
   * "Delete" button + confirmation dialog — separate from the report
   * template deletion in ReportTemplatesPage). Returns the confirmation
   * snackbar ("Report deleted successfully.").
   */
  async deleteReport(): Promise<string> {
    // Same click-vs-re-render race as shareReport() above — retry rather
    // than assume the first click lands.
    const confirmDialog = this.page.locator('mat-dialog-container').last();
    let opened = false;
    for (let attempt = 0; attempt < 3 && !opened; attempt++) {
      await this.page.getByRole('button', { name: 'Delete' }).click();
      opened = await confirmDialog
        .waitFor({ state: 'visible', timeout: 5_000 })
        .then(() => true)
        .catch(() => false);
    }
    if (!opened) {
      throw new Error('Delete confirmation dialog did not open after 3 attempts.');
    }
    await this.page.locator('#btn-delete-report').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delet');
    return this.lastSnackbarMessage;
  }
}
