import { expect, Locator, Page } from '@playwright/test';
import { captureSnackbar, isOrganizationAlreadyExistsMessage } from './Snackbar';
import { actionUntilVisible, dismissDialogIfOpen } from './retry';

export interface DistributorData {
  name: string;
  contactPhone: string;
  salesEmail: string;
  contactEmail: string;
  userFirstName: string;
  userLastName: string;
  userPhone: string;
  userEmail: string;
}

export class DistributorsPage {
  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-distributors').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

async createDistributor(data: DistributorData) {
  // Retry the trigger click until the dialog actually appears — same
  // click-vs-re-render race proven live elsewhere in this app.
  const dialog = this.page.locator('mat-dialog-container').last();
  await actionUntilVisible(
    () => this.page.getByRole('button', { name: 'ADD NEW DISTRIBUTOR' }).click(),
    dialog,
    { description: 'Add Distributor dialog' }
  );

  await dialog.locator('input[name="ng.form0.name"]').fill(data.name);
  await dialog.locator('input[name="ng.form0.contactPhone"]').fill(data.contactPhone);
  await dialog.locator('input[name="ng.form0.salesEmail"]').fill(data.salesEmail);
  await dialog.locator('input[name="ng.form0.contactEmail"]').fill(data.contactEmail);
  await dialog.locator('input[name="ng.form0.userFirstName"]').fill(data.userFirstName);
  await dialog.locator('input[name="ng.form0.userLastName"]').fill(data.userLastName);
  await dialog.locator('input[name="ng.form0.userPhone"]').fill(data.userPhone);
  await dialog.locator('input[name="ng.form0.userEmail"]').fill(data.userEmail);

  await dialog.getByRole('button', { name: 'Save' }).click();
}

  async handleCreateNewPrompt() {
    const createNewButton = this.page.getByRole('button', { name: 'Create New' });
    if (await createNewButton.isVisible().catch(() => false)) {
      await createNewButton.click();
    }
  }

  /**
   * Captures the confirmation snackbar after createDistributor() +
   * handleCreateNewPrompt(). "Organization with id already exists" is an
   * accepted outcome for this flow, not a failure — per explicit
   * instruction, callers check this return value and stop (passing)
   * rather than continuing on to assert a fresh Distributor was created.
   * The dialog can stay open after that particular message, so close it
   * defensively.
   */
  async verifySnackbar(): Promise<string> {
    const message = await captureSnackbar(this.page);
    if (isOrganizationAlreadyExistsMessage(message)) {
      await dismissDialogIfOpen(this.page);
    }
    return message;
  }

async searchDistributor(name: string) {
  await this.page.getByPlaceholder('Search').fill(name);
  const row = this.page.locator('tr', { hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 10000 });
}

private async openFirstDistributorActions() {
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
      await this.openFirstDistributorActions();
      await menuItem.click({ timeout: 5_000 }).catch(() => {});
    },
    dialog,
    { description }
  );
}

async deleteFirstDistributor() {
  await this.searchDistributor('Test Distributor');

  const addedMessage = 'Distributor added'; // or capture dynamically below

  await this.clickRowMenuItem(this.page.locator('#btn-delete-menui'), 'Delete');
  await this.page.locator('#btn-delete-distributor').click();

  const message = await captureSnackbar(this.page, addedMessage);

  expect(message).toContain('deleted');
  return message;
}

/** Reads the "Distributors (N)" total off the page title. */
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

  // A literal "(0)" here essentially never happens in this environment
  // (there are always several real Distributors present). networkidle can
  // resolve slightly before the list's own API call repaints the title —
  // the same trailing-refresh race already seen and fixed elsewhere in
  // this app — so retry a genuine 0 a few times before trusting it.
  for (let attempt = 0; attempt < 5 && count === 0; attempt++) {
    await this.page.waitForTimeout(300);
    count = await readOnce();
  }

  return count;
}

}
