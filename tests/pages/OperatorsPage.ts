import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

export interface OperatorData {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  /** Selects the first option in the "Contractor" dropdown. Defaults to true. */
  selectContractor?: boolean;
}

/**
 * The Organizations > Operators page (Supporter role). Unlike
 * Distributors/Contractors (which list companies), this page lists
 * individual Operator *users* directly — "Add Operator" sends an
 * invitation email exactly like UsersPage.createUser(), and its delete
 * flow reuses the same "#btn-confirm-delete-user" confirmation dialog.
 */
export class OperatorsPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-operators').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async createOperator(data: OperatorData) {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.getByRole('button', { name: 'ADD NEW OPERATOR' }).click(),
      dialog,
      { description: 'Add Operator dialog' }
    );

    // Selected via the "name$=" formcontrol suffix (not getByLabel) because
    // the dialog also has a separate "Phone code" field whose label text
    // contains "Phone" as a substring, which would make getByLabel('Phone')
    // ambiguous — same reasoning already applied in ContractorsPage /
    // DistributorsPage for their name/phone/email fields.
    await dialog.locator('input[name$=".firstName"]').fill(data.firstName);
    await dialog.locator('input[name$=".lastName"]').fill(data.lastName);
    await dialog.locator('input[name$=".contactNo"]').fill(data.phone);
    await dialog.locator('input[name$=".email"]').fill(data.email);

    if (data.selectContractor !== false) {
      await dialog.getByLabel('Contractor').click();
      await this.page.getByRole('option').first().click();
    }

    const submit = dialog.locator('#btn-submit-user-form');
    await expect(submit).toBeEnabled();
    await submit.click();

    // Creating an Operator also sends an invitation email, same as
    // UsersPage.createUser(); give it the same extra headroom.
    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage, 20000);
    return this.lastSnackbarMessage;
  }

  async searchOperator(name: string) {
    // Not a hasText match against the row's own text — see
    // ReportTemplatesPage.searchTemplate()'s comment: this app's tables
    // truncate a long name in the DOM with a literal "...", so matching
    // the row by the full name can fail even though the search box's own
    // filtering is instant and correct. Trust the search.
    await this.page.getByPlaceholder('Search').fill(name);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    const row = this.page.locator('tbody tr').first();
    await expect(row).toBeVisible({ timeout: 10_000 });
  }

  private async openRowActions() {
    const row = this.page.locator('tbody tr').first();
    await row.waitFor({ state: 'visible' });
    await row.locator('i.menu-dots[data-bs-toggle="dropdown"]').click();
    return row;
  }

  /**
   * Opens the row's actions dropdown and clicks a menu item inside it,
   * retrying the whole open+click if the item gets detached mid-click (the
   * dropdown occasionally re-renders right after opening — same race
   * already seen and fixed this way elsewhere: DistributorsPage,
   * TemplatesPage, SeriesPage, UsersPage).
   *
   * Also confirms the dialog the menu item is supposed to open actually
   * appears, not just that the click didn't throw — confirmed live
   * elsewhere in this app (ReportsPage.shareReport()) that a click can
   * silently miss (no exception, dialog just never opens) when it lands
   * right as the row re-renders. Every menu item here opens a
   * mat-dialog-container, so that's a reliable, generic confirmation
   * regardless of which item was clicked.
   */
  private async clickRowMenuItem(menuItem: Locator, description: string) {
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      async () => {
        await this.openRowActions();
        await menuItem.click({ timeout: 5_000 }).catch(() => {});
      },
      dialog,
      { description }
    );
  }

  async deleteOperator(name: string) {
    await this.searchOperator(name);
    await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');
    await this.page.locator('#btn-confirm-delete-user').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delete');
    return this.lastSnackbarMessage;
  }

  /**
   * Deletes the row matching `name` if one exists, otherwise does nothing.
   * Used defensively (e.g. at the start of the CRUD test) to clear a
   * leftover row from an earlier run that failed between creating and
   * deleting its own test operator — that kind of orphan was seen to
   * inflate the Operators count used in the dashboard comparison test.
   */
  async deleteIfExists(name: string): Promise<void> {
    // Same "trust the search" reasoning as searchOperator() above — but
    // unlike searchOperator() (only ever called when the row is expected
    // to exist), zero matches is the NORMAL, expected outcome here most
    // of the time. So this must actually tell a real data row apart from
    // the table's own "no record found" empty-state row (same check
    // waitForFilteredCount() already uses below) — otherwise this
    // defensive no-op helper would start a doomed delete attempt on a row
    // that was never really there.
    await this.page.getByPlaceholder('Search').fill(name);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    const row = this.page.locator('tbody tr').first();
    const isEmptyState = (await row.locator('.no-record-text').count().catch(() => 0)) > 0;
    const exists = !isEmptyState && (await row.isVisible({ timeout: 3_000 }).catch(() => false));
    if (exists) {
      await this.deleteOperator(name);
    }
  }

  private parseCount(titleText: string): number {
    const match = titleText.match(/\((\d+)\)/);
    if (!match) {
      throw new Error(`Could not find a "(N)" count in the page title "${titleText}".`);
    }
    return parseInt(match[1], 10);
  }

  /** Reads the "Operators (N)" total off the page title. */
  async getTotalCount(): Promise<number> {
    await this.page.waitForLoadState('networkidle').catch(() => {});
    return this.parseCount(await this.page.locator('.page-title').innerText());
  }

  private async openFilterPanel() {
    const statusSelect = this.page.locator('#status');
    if (!(await statusSelect.isVisible().catch(() => false))) {
      await this.page.locator('#btn-filter-control-handler').click();
    }
  }

  private async closeFilterPanel() {
    // Not asserted toBeHidden() here: live testing found the submit
    // button stays a "visible" element (non-zero size, no display:none)
    // to Playwright even once the panel is visually collapsed, so that
    // assertion is unreliable as a close-confirmation signal.
    await this.page.locator('#btn-filter-control-handler').click();
  }

  /**
   * Selects `status` in the already-open Status dropdown, applies it, and
   * returns the resulting "(N)" total from the page title.
   */
  private async applyStatusFilter(status: 'Active' | 'In-Active'): Promise<number> {
    const statusSelect = this.page.locator('#status');

    // Selecting a status a second time in the same open panel was found,
    // live, to occasionally not register on the first click (the dropdown
    // opens and the option click succeeds, but the select's displayed
    // value silently stays on the previous status) — confirm the select
    // actually shows the new value before submitting, retrying the
    // open+click if it doesn't.
    for (let attempt = 0; attempt < 3; attempt++) {
      await statusSelect.click();
      await this.page.getByRole('option', { name: status, exact: true }).click();

      if ((await statusSelect.innerText()).trim() === status) {
        break;
      }
    }

    await this.page.locator('#btn-submit-filters').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});

    return this.waitForFilteredCount(status);
  }

  private normalizeStatus(text: string): string {
    return text.trim().toLowerCase().replace(/[\s-]/g, '');
  }

  /**
   * The page title's "(N)" count can briefly still show the PREVIOUS
   * filter's value (or the unfiltered total) right after Apply, before the
   * filtered list itself repaints. A plain "poll until two consecutive
   * reads agree" check was found, live, to still get fooled by this: if
   * the stale count simply hasn't started changing yet, two polls in a
   * row can both catch the same stale number and look "stable" — this was
   * root-caused as the source of a real dashboard-vs-page mismatch
   * (received the *unfiltered* total instead of the Active-filtered one).
   *
   * Instead of trusting the title alone, positively confirm the actual row
   * data reflects the requested filter: either every visible row's status
   * cell matches `status`, or the table shows its "No record found" empty
   * state for a zero-count filter. Only once that's true is the title
   * count trustworthy.
   */
  private async waitForFilteredCount(status: 'Active' | 'In-Active'): Promise<number> {
    const expected = this.normalizeStatus(status);
    const rows = this.page.locator('tbody tr');

    for (let attempt = 0; attempt < 15; attempt++) {
      const rowCount = await rows.count();
      const isEmptyState = rowCount === 1 && (await rows.first().locator('.no-record-text').count()) > 0;

      if (isEmptyState) {
        return 0;
      }

      if (rowCount > 0) {
        const statusTexts = await rows.locator('td.mat-column-status').allInnerTexts();
        const allMatch =
          statusTexts.length === rowCount && statusTexts.every((text) => this.normalizeStatus(text) === expected);
        if (allMatch) {
          return this.parseCount(await this.page.locator('.page-title').innerText());
        }
      }

      await this.page.waitForTimeout(300);
    }

    // Fall back to the previous stabilize-by-polling approach as a last
    // resort rather than throwing, in case the row/status markup changes.
    return this.readStableCount();
  }

  private async readStableCount(): Promise<number> {
    let previous = this.parseCount(await this.page.locator('.page-title').innerText());
    for (let attempt = 0; attempt < 10; attempt++) {
      await this.page.waitForTimeout(300);
      const current = this.parseCount(await this.page.locator('.page-title').innerText());
      if (current === previous) {
        return current;
      }
      previous = current;
    }
    return previous;
  }

  /**
   * Filters by a single status, applies, and returns the resulting "(N)"
   * total from the page title. Used to reconcile the dashboard's
   * Active/In-Active breakdown against this page — the dashboard only
   * ever counts Active + In-Active, excluding Invited/pending and Deleted
   * operators, which this page's own unfiltered total does include.
   *
   * Opens and closes the filter panel around a single status application.
   * When reading both Active and In-Active back to back, prefer
   * getActiveAndInactiveTotal() instead, which keeps the panel open
   * across both — closing and reopening it between them was found (live,
   * against the real app) to silently leave the list on its unfiltered
   * count instead of the newly applied filter.
   */
  async countByStatus(status: 'Active' | 'In-Active'): Promise<number> {
    await this.openFilterPanel();

    const resetButton = this.page.locator('#btn-reset-filters');
    if (await resetButton.isEnabled()) {
      await resetButton.click();
    }

    const count = await this.applyStatusFilter(status);
    await this.closeFilterPanel();
    return count;
  }

  /** Sums the Active + In-Active counts — what the dashboard's "Total Operators" card counts. */
  async getActiveAndInactiveTotal(): Promise<number> {
    await this.openFilterPanel();

    const resetButton = this.page.locator('#btn-reset-filters');
    if (await resetButton.isEnabled()) {
      await resetButton.click();
    }

    // Apply both filters back to back with the panel kept open the whole
    // time, instead of closing/reopening between them (see countByStatus's
    // doc comment for why).
    const active = await this.applyStatusFilter('Active');
    const inactive = await this.applyStatusFilter('In-Active');

    await this.closeFilterPanel();
    return active + inactive;
  }
}
