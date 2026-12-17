import { expect, test } from '../fixtures/roleTest';
import { InstrumentsPage } from '../pages/InstrumentsPage';

// A Supporter's Instruments page is read-only and simplified: no
// "ADD NEW INSTRUMENTS" button, no per-row actions menu, and — confirmed
// live — no "Filter" panel either (the `summary.btn-filter` toggle other
// roles get simply isn't rendered), so filterByInstrumentType() isn't
// exercised here. Supporters can still browse, sort and drill into
// instrument details. Their sidebar "Instruments" link is a direct link
// (like Distributor, Contractor and Operator), not the Engineer's
// two-step expandable menu, so every test here uses openViaDirectLink().

test('Supporter can open the Instruments page (read-only)', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  await expect(sharedPage.getByRole('button', { name: 'ADD NEW INSTRUMENTS' })).toHaveCount(0);

  const total = await instruments.getStatCount('Instruments');
  expect(total).toBeGreaterThan(0);
});

test('Supporter - Sort By dropdown sorts the grid', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  await instruments.sortBy('Serial Number');

  const serials = (await instruments.getVisibleSerialNumbers()).map(Number).filter((n) => !Number.isNaN(n));
  expect(serials.length).toBeGreaterThan(0);

  const sortedAscending = [...serials].sort((a, b) => a - b);
  expect(serials).toEqual(sortedAscending);
});

test('Supporter - Clicking an instrument opens its details page', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  const serialNumber = await instruments.openFirstInstrumentDetails();
  expect(serialNumber.length).toBeGreaterThan(0);
});
