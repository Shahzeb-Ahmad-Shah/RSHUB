import { expect, test } from '../fixtures/roleTest';
import { captureSnackbar } from '../pages/Snackbar';

const measurementOptions = [
  { name: 'Map visualization', hrefPattern: /\/map-visualization/ },
  { name: 'RetroSign GRX', hrefPattern: /\/measurements\/retro-sign-grx/ },
  { name: 'LTL3500', hrefPattern: /\/measurements\/LTL3500/ },
];

test('Contractor can open all Measurements pages', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  await sharedPage.goto('/', { waitUntil: 'domcontentloaded' });

for (const option of measurementOptions) {
  await test.step(`Open ${option.name}`, async () => {
    const menuButton = sharedPage.getByRole('button', { name: 'Measurements', exact: false });
    await expect(menuButton).toBeVisible();

    const isExpanded = (await menuButton.getAttribute('aria-expanded')) === 'true';
    if (!isExpanded) {
      await menuButton.click();
    }

    const link = sharedPage.getByRole('link', { name: option.name, exact: true });
    await expect(link).toBeVisible();
    await link.click({ force: true });

    await expect(sharedPage).toHaveURL(option.hrefPattern);

    const pageTitle = sharedPage.locator('.page-title').filter({ hasText: option.name });
    await expect(pageTitle).toBeVisible({ timeout: 20_000 });

    const snackbar = sharedPage.locator('.mat-mdc-snack-bar-label').last();
    const hasSnackbar = await snackbar.isVisible().catch(() => false);

    if (hasSnackbar) {
      const message = await captureSnackbar(sharedPage);
      expect(message.toLowerCase(), `Unexpected error on ${option.name}`).not.toContain('error');
    }
  });
}
});