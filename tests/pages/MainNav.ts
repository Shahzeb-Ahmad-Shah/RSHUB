import { Page } from '@playwright/test';

export class MainNav {
  constructor(private page: Page) {}

  async openInstruments() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-instruments').click();
    await this.page.locator('#sb-submenu-instrument').click();
  }

  async openInstrumentConfigurations() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-instruments').click();
    await this.page.locator('#sb-submenu-instrument-configurations').click();
  }

  async openUsers() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-users').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async openDistributors() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-distributors').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }

  async openContractors() {
    await this.page.goto('/');
    await this.page.locator('#sb-menu-organizations').click();
    await this.page.locator('#sb-menu-contractors').click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
}
