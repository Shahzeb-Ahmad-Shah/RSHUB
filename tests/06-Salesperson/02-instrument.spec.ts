import { test, expect } from '../fixtures/roleTest';
import { InstrumentsPage } from '../pages/InstrumentsPage';

// Unlike the Supporter, a Salesperson has full Instruments CRUD access
// ("ADD NEW Instruments" button and a per-row actions menu are both
// present). Their sidebar "Instruments" link is a direct link (like
// Distributor, Contractor and Operator), not the Engineer's two-step
// expandable menu, so every test here uses openViaDirectLink() instead of
// open().

test('Instrument CRUD Operations', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  await instruments.createInstrument({
    serialNumber: '54321',
    purchaseDate: '06/15/2026',
    warrantyYears: '5 years',
  });

  await instruments.search('54321');
  await instruments.edit();

  await instruments.search('54321');
  await instruments.delete();
});

test('Instruments - Sort By dropdown sorts the grid', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  await instruments.sortBy('Serial Number');

  const serials = (await instruments.getVisibleSerialNumbers()).map(Number).filter((n) => !Number.isNaN(n));
  expect(serials.length).toBeGreaterThan(0);

  const sortedAscending = [...serials].sort((a, b) => a - b);
  expect(serials).toEqual(sortedAscending);
});

test('Instruments - Filter by instrument type', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  await instruments.filterByInstrumentType('LTL3500');

  const models = await instruments.getInstrumentModels();
  expect(models.length).toBeGreaterThan(0);
  for (const model of models) {
    expect(model).toBe('LTL3500');
  }

  await instruments.filterByInstrumentType('RetroSign GRX');

  const grxModels = await instruments.getInstrumentModels();
  expect(grxModels.length).toBeGreaterThan(0);
  for (const model of grxModels) {
    expect(model).toBe('RetroSign GRX');
  }

  await instruments.filterByInstrumentType('All');
});

test('Instruments - Clickable summary stickers filter the grid', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  const criticalCount = await instruments.getStatCount('Critical');
  test.skip(criticalCount === 0, 'No critical instruments in this environment to verify the sticker filter against.');

  const isActive = await instruments.toggleStatSticker('Critical');
  expect(isActive).toBe(true);

  const totalAfterFilter = await instruments.getStatCount('Instruments');
  expect(totalAfterFilter).toBe(criticalCount);

  const models = await instruments.getInstrumentModels();
  expect(models.length).toBe(criticalCount);

  const isActiveAfterToggleOff = await instruments.toggleStatSticker('Critical');
  expect(isActiveAfterToggleOff).toBe(false);
});

test('Instruments - Clicking an instrument opens its details page', async ({ sharedPage }) => {
  const instruments = new InstrumentsPage(sharedPage);
  await instruments.openViaDirectLink();

  const serialNumber = await instruments.openFirstInstrumentDetails();
  expect(serialNumber.length).toBeGreaterThan(0);
});
