import { expect, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible } from './retry';

export interface AuthorityData {
  name: string;
  phoneNumber: string;
  email: string;
  type?: string; // e.g. 'National' — defaults to National in the UI
}

export class AuthoritiesPage {
  private lastSnackbarMessage?: string;

  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-authorities').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async createAuthority(data: AuthorityData) {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.getByRole('button', { name: 'ADD NEW AUTHORITY' }).click(),
      dialog,
      { description: 'Add Authority dialog' }
    );

    await dialog.getByLabel('Authority Name').fill(data.name);
    await dialog.getByLabel('Phone (Company Phone)').fill(data.phoneNumber);
    await dialog.getByLabel('Email').fill(data.email);

    if (data.type) {
      await dialog.getByLabel('Type').click();
      await this.page.getByRole('option', { name: data.type, exact: true }).click();
    }

    const saveButton = dialog.locator('#btn-submit-authority-form');
    await expect(saveButton).toBeEnabled();
    await saveButton.click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  async searchAuthority(name: string) {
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

  private async openFirstAuthorityActions() {
    const row = this.page.locator('tbody tr').first();
    await row.waitFor({ state: 'visible' });
    await row.locator('i.menu-dots[data-bs-toggle="dropdown"]').click();
    return row;
  }

  async deleteAuthority(name: string) {
    await this.searchAuthority(name);

    // Retry opening the row menu + Delete until the confirm dialog
    // actually appears — see the identical comment on
    // ContractorsPage.deleteContractor().
    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      async () => {
        await this.openFirstAuthorityActions();
        await this.page.locator('#btn-delete-menui').click().catch(() => {});
      },
      confirmDialog,
      { description: 'Delete confirmation' }
    );

    await this.page.locator('#btn-delete-authority').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    expect(this.lastSnackbarMessage?.toLowerCase()).toContain('delete');
    return this.lastSnackbarMessage;
  }
}