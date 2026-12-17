import { test, expect } from '../fixtures/roleTest';
import { InstrumentsPage } from '../pages/InstrumentsPage';

test('Instrument CRUD Operations', async ({ sharedPage }) => {
    const instruments = new InstrumentsPage(sharedPage);
    await instruments.open();

    await instruments.createInstrument({
        serialNumber: '12345',
        purchaseDate: '06/15/2026',
        warrantyYears: '5 years',
    });

    await instruments.search('12345');
    await instruments.edit();

    await instruments.search('12345');
    await instruments.delete();
});

test('Instruments - Sort By dropdown sorts the grid', async ({ sharedPage }) => {
    const instruments = new InstrumentsPage(sharedPage);
    await instruments.open();

    await instruments.sortBy('Serial Number');

    const serials = (await instruments.getVisibleSerialNumbers()).map(Number).filter((n) => !Number.isNaN(n));
    expect(serials.length).toBeGreaterThan(0);

    const sortedAscending = [...serials].sort((a, b) => a - b);
    expect(serials).toEqual(sortedAscending);
});

test('Instruments - Filter by instrument type', async ({ sharedPage }) => {
    const instruments = new InstrumentsPage(sharedPage);
    await instruments.open();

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
    await instruments.open();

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
    await instruments.open();

    const serialNumber = await instruments.openFirstInstrumentDetails();
    expect(serialNumber.length).toBeGreaterThan(0);
});
