import { test as base, Page } from '@playwright/test';

type WorkerFixtures = {
  sharedPage: Page;
};

export const test = base.extend<{}, WorkerFixtures>({
  sharedPage: [async ({ browser }, use, workerInfo) => {
    const storageState = workerInfo.project.use.storageState;
    const context = await browser.newContext(
      storageState ? { storageState } : undefined,
    );
    const page = await context.newPage();

    await use(page);
    await context.close();
  }, { scope: 'worker' }],
});

export { expect } from '@playwright/test';
