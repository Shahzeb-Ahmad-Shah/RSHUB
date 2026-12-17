import { expect, test } from '../fixtures/roleTest';

test('Distributor can open the Instruments page', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  await sharedPage.goto('/', {
    waitUntil: 'domcontentloaded',
  });
  await sharedPage.getByRole('link', { name: 'Instruments', exact: true }).click();

  await expect(sharedPage).toHaveURL(/\/instrument(?:$|[/?])/);
  await expect(sharedPage.getByText('Instruments', { exact: true }).first()).toBeVisible();
  await sharedPage.waitForTimeout(2_000);
});
