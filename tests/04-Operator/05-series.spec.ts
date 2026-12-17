import { test } from '../fixtures/roleTest';
import { SeriesPage, InstrumentType } from '../pages/SeriesPage';

const instrumentTypes: InstrumentType[] = ['RetroSign GRX', 'LTL3500'];

// GUESS: toggle labels for Series may not match Templates — confirm per instrument type
const togglesByType: Record<InstrumentType, Record<string, boolean>> = {
  'RetroSign GRX': {},
  'LTL3500': {},
};

for (const instrumentType of instrumentTypes) {
  test(`Operator Series CRUD for ${instrumentType}`, async ({ sharedPage }) => {
    test.setTimeout(60_000);

    const series = new SeriesPage(sharedPage);

    const prefix = instrumentType === 'RetroSign GRX' ? 'GRX' : 'LTL';
    const seriesName = `Test ${prefix} ${Date.now()}`.slice(0, 30);

    await series.open(instrumentType);

    await series.createSeries({
      name: seriesName,
      toggles: togglesByType[instrumentType],
    });

    await series.deleteSeries(seriesName);
  });
}