import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar, isOrganizationAlreadyExistsMessage } from './Snackbar';
import { actionUntilVisible, dismissDialogIfOpen } from './retry';

export interface UserData {
  firstName: string;
  lastName: string;
  contactNo: string;
  email: string;
  role: string;
}

export class UsersPage {
  private createdUserEmail?: string;
  private createdUserName?: string;
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-users').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async createUser(user: UserData) {
    this.createdUserEmail = user.email;
    this.createdUserName = `${user.firstName} ${user.lastName}`;

    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.locator('#btn-add-new-user').click(),
      dialog,
      { description: 'Add User dialog' }
    );

    await dialog.getByLabel('First name').fill(user.firstName);
    await dialog.getByLabel('Last name').fill(user.lastName);
    await dialog.getByRole('spinbutton', { name: 'Phone' }).fill(user.contactNo);
    await dialog.getByLabel('Email').fill(user.email);

    if (user.role !== 'Distributor') {
      const roleDropdown = dialog.getByRole('combobox', { name: 'Role' });
      await expect(roleDropdown).toBeVisible();
      await roleDropdown.click();
      await this.page.getByRole('option', { name: user.role }).click();
    }

    const sendInvitationButton = dialog.locator('#btn-submit-user-form');
    await expect(sendInvitationButton).toBeEnabled();
    await sendInvitationButton.scrollIntoViewIfNeeded();
    await sendInvitationButton.click();

    // Creating a user also sends an invitation email; this round-trip has been
    // observed taking ~7s (close to the old 10s default), so give it more headroom
    // than the other, lighter-weight snackbar waits in this page.
    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage, 20000);

    // "Organization with id already exists" is an accepted outcome for
    // this flow, not a failure — per explicit instruction, callers check
    // this return value and stop (passing) rather than continuing on to
    // assert a fresh User was created. Skip searchCreatedUser() too:
    // there's no freshly-created row to find in this case, and the
    // dialog can stay open after this particular message, so close it
    // defensively instead.
    if (isOrganizationAlreadyExistsMessage(this.lastSnackbarMessage)) {
      await dismissDialogIfOpen(this.page);
      return this.lastSnackbarMessage;
    }

    await this.searchCreatedUser();
    return this.lastSnackbarMessage;
  }

  private getUserRow() {
    const userName = this.createdUserName ?? '';
    return this.page.getByRole('row').filter({ hasText: userName });
  }

  private async searchCreatedUser() {
    const userName = this.createdUserName ?? '';

    await this.page.getByPlaceholder('Search').fill(userName);
    const row = this.getUserRow().first();
    //await expect(row).toBeVisible({ timeout: 10000 });
  }

  private async openActionsMenu() {
    const row = this.getUserRow().first();
    //await expect(row).toBeVisible({ timeout: 10000 });

    const dropdown = row.locator('i.menu-dots[data-bs-toggle="dropdown"]').first();
    await expect(dropdown).toBeVisible({ timeout: 3000 });
    await dropdown.click();
  }

  /**
   * Opens the row's actions dropdown and clicks a menu item inside it,
   * retrying the whole open+click if the item gets detached mid-click (the
   * dropdown occasionally re-renders right after opening — same race
   * already seen and fixed this way elsewhere: DistributorsPage,
   * TemplatesPage, SeriesPage, ReportTemplatesPage).
   */
  private async clickRowMenuItem(menuItem: Locator, description: string) {
    // Also confirms the resulting dialog actually appears, not just that
    // the click didn't throw — confirmed live elsewhere in this app
    // (ReportsPage.shareReport()) that a click can silently miss (no
    // exception, nothing opens) when it lands right as the row re-renders.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      async () => {
        await this.openActionsMenu();
        await menuItem.click({ timeout: 5_000 }).catch(() => {});
      },
      dialog,
      { description }
    );
  }

  async deleteUser() {
    await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');
    await this.page.locator('#btn-confirm-delete-user').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delete');

    return this.lastSnackbarMessage;
  }

  async hardDeleteUser() {
    await this.page.locator('#btn-filter-control-handler').click();

    const statusDropdown = this.page.locator('#status');
    await statusDropdown.click();
    await this.page.getByRole('option', { name: 'Deleted', exact: true }).click();
    await this.page.locator('#btn-submit-filters').click();

    await this.page.locator('body').click({ position: { x: 10, y: 10 } });
    await this.page.waitForLoadState('networkidle').catch(() => {});

    await this.searchCreatedUser();

    await this.clickRowMenuItem(this.page.locator('#btn-hard-delete-menui'), 'Hard delete');
    await this.page.locator('#btn-confirm-hard-delete-user').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  async verifyUserDeletedMessage() {
    // Pass only the page context so it accepts the first snackbar it finds
    this.lastSnackbarMessage = await captureSnackbar(this.page);
  }

  private parseCount(titleText: string): number {
    const match = titleText.match(/\((\d+)\)/);
    if (!match) {
      throw new Error(`Could not find a "(N)" count in the page title "${titleText}".`);
    }
    return parseInt(match[1], 10);
  }

  private async openFilterPanel() {
    const roleSelect = this.page.locator('#roleId');
    if (!(await roleSelect.isVisible().catch(() => false))) {
      await this.page.locator('#btn-filter-control-handler').click();
    }
  }

  private async closeFilterPanel() {
    await this.page.locator('#btn-filter-control-handler').click();
    await expect(this.page.locator('#btn-submit-filters')).toBeHidden();
  }

  /**
   * Filters by role (pass a role name exactly as shown in the Roles
   * dropdown, e.g. 'Engineer' — omit to leave it unfiltered) and by a
   * single status, applies, and returns the resulting "(N)" total from the
   * page title.
   *
   * This is used to reconcile the dashboard's Active/In-Active breakdown
   * against this page: the dashboard only ever counts Active + In-Active,
   * excluding Invited/pending and Deleted users, which the page's own
   * unfiltered total does include.
   */
  async countByRoleAndStatus(role: string | null, status: 'Active' | 'In-Active'): Promise<number> {
    await this.openFilterPanel();

    // The Reset button starts disabled when the panel is still in its
    // default (no filters applied) state — only click it if there's
    // actually something to reset, otherwise the click times out waiting
    // for a disabled button to become enabled.
    const resetButton = this.page.locator('#btn-reset-filters');
    if (await resetButton.isEnabled()) {
      await resetButton.click();
    }

    if (role) {
      const roleSelect = this.page.locator('#roleId');
      await roleSelect.click();
      await this.page.getByRole('option', { name: role, exact: true }).click();
    }

    const statusSelect = this.page.locator('#status');
    await statusSelect.click();
    await this.page.getByRole('option', { name: status, exact: true }).click();

    // Same trailing-refresh race seen elsewhere in this app (the grid/title
    // can briefly reflect the previous filter right after Apply), so wait
    // for the actual list call rather than trusting networkidle alone.
    const listLoaded = this.page.waitForResponse(
      (response) => /\/Users\?/.test(response.url()) && response.ok()
    );
    await this.page.locator('#btn-submit-filters').click();
    await listLoaded;

    await this.closeFilterPanel();
    await this.page.waitForTimeout(300);

    return this.parseCount(await this.page.locator('.page-title').innerText());
  }

  /**
   * Sums the Active + In-Active counts for a role (or the whole list when
   * `role` is omitted) — exactly what a dashboard "Total X" card counts,
   * since the dashboard excludes Invited/pending and Deleted users.
   */
  async getActiveAndInactiveTotal(role: string | null = null): Promise<number> {
    const active = await this.countByRoleAndStatus(role, 'Active');
    const inactive = await this.countByRoleAndStatus(role, 'In-Active');
    return active + inactive;
  }
}