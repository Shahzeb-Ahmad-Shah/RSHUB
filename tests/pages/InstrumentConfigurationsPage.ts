import { expect, Page } from '@playwright/test';
import { captureSnackbar } from './Snackbar';
import { actionUntilVisible, retryStep } from './retry';

export interface InstrumentConfigurationData {
  serialNumber: string;
  instrumentType: string;
  environment: string;
}

export class InstrumentConfigurationsPage {
  constructor(private page: Page) {}

  async open() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-instruments').click();
    await this.page.locator('#sb-submenu-instrument-configurations').click();
  }

async createInstrumentConfiguration(data: InstrumentConfigurationData) {
  // Retry the trigger click until the dialog actually appears — same
  // click-vs-re-render race proven live elsewhere in this app.
  const dialog = this.page.locator('mat-dialog-container').last();
  await actionUntilVisible(
    () => this.page.getByRole('button', { name: 'Add Instrument Configuration', exact: true }).click(),
    dialog,
    { description: 'Add Instrument Configuration dialog' }
  );

  await dialog.getByLabel('Serial Number').fill(data.serialNumber);

  await dialog.getByLabel('Instrument Type').click();
  await this.page.getByRole('option', { name: data.instrumentType }).click();

  await dialog.getByLabel('Environment').click();
  await this.page.getByRole('option', { name: data.environment }).click();

  await dialog.getByRole('button', { name: 'Add Instrument Configuration' }).click();

  await captureSnackbar(this.page);
}

  async searchConfiguration(serialNumber: string) {
    await this.page.getByPlaceholder('Search').fill(serialNumber);
    await this.page.waitForTimeout(1000);
  }

  async routeConfigurationToTest() {
    // Retry opening the row menu + the menu item until it actually
    // registers — the same dropdown-open-then-click race already proven
    // live and fixed the same way across the other page objects
    // (ReportsPage.shareReport(), etc.). "Route to test" doesn't open a
    // dialog, so there's no separate confirm locator to wait on here;
    // retryStep just re-attempts the whole open+click if captureSnackbar
    // never sees a confirmation, which is the direct symptom of the click
    // having silently missed.
    await retryStep(
      async () => {
        await this.page.locator('[data-bs-toggle="dropdown"]').first().click();
        await this.page.getByRole('menuitem', { name: 'Route to test' }).click();
        await captureSnackbar(this.page, undefined, 8_000);
      },
      { attempts: 3, description: 'Route to test' }
    );
  }

}
