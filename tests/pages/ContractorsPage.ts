import { expect, Page } from '@playwright/test';
import { captureSnackbar, isOrganizationAlreadyExistsMessage } from './Snackbar';
import { actionUntilVisible, dismissDialogIfOpen } from './retry';

export interface ContractorData {
  name: string;
  contactPhone: string;
  salesEmail: string;
  contactEmail: string;
  userFirstName: string;
  userLastName: string;
  userPhone: string;
  userEmail: string;
  selectDistributor?: boolean;
}

export class ContractorsPage {
  private lastSnackbarMessage?: string;
  
  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-contractors').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async createContractor(data: ContractorData) {
    // Retry the trigger click until the dialog actually appears — same
    // click-vs-re-render race proven live elsewhere in this app.
    const dialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      () => this.page.getByRole('button', { name: 'ADD NEW CONTRACTOR' }).click(),
      dialog,
      { description: 'Add Contractor dialog' }
    );

    const nameInput = dialog.locator('input[name$=".name"]');
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.fill(data.name);

    await dialog.locator('input[name$=".contactPhone"]').fill(data.contactPhone);
    await dialog.locator('input[name$=".salesEmail"]').fill(data.salesEmail);
    await dialog.locator('input[name$=".contactEmail"]').fill(data.contactEmail);

    if (data.selectDistributor !== false) {
      await this.selectDistributor(dialog);
    }

    await dialog.locator('input[name$=".userFirstName"]').fill(data.userFirstName);
    await dialog.locator('input[name$=".userLastName"]').fill(data.userLastName);
    await dialog.locator('input[name$=".userPhone"]').fill(data.userPhone);
    await dialog.locator('input[name$=".userEmail"]').fill(data.userEmail);

    await dialog.getByRole('button', { name: 'Save' }).click();
    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);

    // "Organization with id already exists" is an accepted outcome for
    // this flow, not a failure — per explicit instruction, callers check
    // this return value and stop (passing) rather than continuing on to
    // assert a fresh Contractor was created. The dialog can stay open
    // after this particular message, so close it defensively.
    if (isOrganizationAlreadyExistsMessage(this.lastSnackbarMessage)) {
      await dismissDialogIfOpen(this.page);
    }

    return this.lastSnackbarMessage;
  }

private async selectDistributor(dialog: ReturnType<Page['locator']>) {
  const distributorSelect = dialog.getByLabel('Distributor');
  await distributorSelect.waitFor({ state: 'visible' });
  await distributorSelect.click();

  await this.page.getByRole('option').first().click();
}
/*
  async verifyContractorCreated(name: string) {
    const row = this.page.locator('tbody tr').filter({ hasText: name }).first();
    await expect(row).toBeVisible();
  } */

  async searchContractor(name: string) {
    await this.page.getByPlaceholder('Search').fill(name);
    await this.page.waitForTimeout(1000);
    const row = this.page.locator('tr', { hasText: name }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
  }

  private async openActions() {
    const row = this.page.locator('tbody tr').first();
    await row.waitFor({ state: 'visible' });
    await row.locator('i.menu-dots[data-bs-toggle="dropdown"]').click();
    return row;
  }

  async deleteContractor() {
    await this.searchContractor('Test Contractor');

    // Retry opening the row menu + Delete until the confirm dialog
    // actually appears, not just until the clicks stop throwing —
    // confirmed live elsewhere in this app (ReportsPage.shareReport(),
    // and the same upgrade already made to every other page object's
    // row-menu helper) that a click can silently miss when it lands right
    // as the row re-renders, with no exception at all.
    const confirmDialog = this.page.locator('mat-dialog-container').last();
    await actionUntilVisible(
      async () => {
        await this.openActions();
        await this.page.locator('#btn-delete-menui').click().catch(() => {});
      },
      confirmDialog,
      { description: 'Delete confirmation' }
    );

    await this.page.locator('#btn-delete-contractor').click();

    this.lastSnackbarMessage = await captureSnackbar(this.page, this.lastSnackbarMessage);
    return this.lastSnackbarMessage;
  }

  /** Reads the "Contractors (N)" total off the page title. */
  async getTotalCount(): Promise<number> {
    await this.page.waitForLoadState('networkidle').catch(() => {});

    const readOnce = async () => {
      const text = await this.page.locator('.page-title').innerText();
      const match = text.match(/\((\d+)\)/);
      if (!match) {
        throw new Error(`Could not find a "(N)" count in the page title "${text}".`);
      }
      return parseInt(match[1], 10);
    };

    let count = await readOnce();

    // Same trailing-refresh race as DistributorsPage.getTotalCount(): a
    // literal "(0)" essentially never happens here (there are always
    // several real Contractors present), so retry a genuine 0 a few times
    // before trusting it.
    for (let attempt = 0; attempt < 5 && count === 0; attempt++) {
      await this.page.waitForTimeout(300);
      count = await readOnce();
    }

    return count;
  }
}