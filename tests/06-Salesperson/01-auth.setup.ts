import { test as setup } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { currentEnv } from '../config/environments';

setup.setTimeout(0);

setup('authenticate salesperson', async ({ page }) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.startLoginFlow(currentEnv.users.salesperson, currentEnv.password);

  await login.dismissOptionalPrompt();
  await page.waitForURL('**/dashboard**').catch(() => {});

  await page.context().storageState({
    path: 'playwright/.auth/salesperson.json',
  });
});
