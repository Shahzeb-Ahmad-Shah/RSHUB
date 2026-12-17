import { test as setup } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { currentEnv } from '../config/environments';

setup.setTimeout(0);

setup('authenticate', async ({ page }) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.startLoginFlow(currentEnv.users.engineer, currentEnv.password);

  // handle optional screen safely
  await login.dismissOptionalPrompt();

  // IMPORTANT: wait until REAL app loads (not login)
  await page.waitForURL('**/dashboard**').catch(() => {});

  // NOW save FULL state
  await page.context().storageState({
    path: 'playwright/.auth/user.json',
  });
});