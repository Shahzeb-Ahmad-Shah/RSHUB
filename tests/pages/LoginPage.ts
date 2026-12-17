import { Page } from '@playwright/test';

export class LoginPage {
  readonly page: Page;
  readonly URL = '/login';

  constructor(page: Page) {
    this.page = page;
  }

  async goto() {
    await this.page.goto(this.URL);
  }

  async clickLoginButton() {
    await this.page.getByRole('button', { name: 'Login' }).click();
  }

  async fillEmail(email: string) {
    await this.page.getByLabel('Email, phone, or Skype').fill(email);
    await this.page.getByRole('button', { name: 'Next' }).click();
  }

  async fillPassword(password: string) {
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: 'Sign in' }).click();
  }


  async startLoginFlow(email: string, password?: string) {
    await this.clickLoginButton();
    await this.fillEmail(email);
    if (password !== undefined) {
      await this.fillPassword(password);
    }
  }

  async dismissOptionalPrompt() {
    console.log('dismissOptionalPrompt: start');
    await this.page.waitForTimeout(1000);

    const checkbox = this.page.locator('#KmsiCheckboxField');
    const checkboxVisible = await checkbox.isVisible().catch(() => false);
    console.log('dismissOptionalPrompt: checkboxVisible=', checkboxVisible);
    if (checkboxVisible) {
      await checkbox.scrollIntoViewIfNeeded();
      await checkbox.check();
      console.log('dismissOptionalPrompt: checkbox checked');
    }

    const yesButton = this.page.locator('input#idSIButton9');
    const yesVisible = await yesButton.isVisible().catch(() => false);
    console.log('dismissOptionalPrompt: yesVisible=', yesVisible);
    if (yesVisible) {
      await yesButton.scrollIntoViewIfNeeded();
      await yesButton.click();
      console.log('dismissOptionalPrompt: yes clicked');
    }

    console.log('dismissOptionalPrompt: done');
  }
}
