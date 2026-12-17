import { test } from '../fixtures/roleTest';
import { InstrumentConfigurationsPage } from '../pages/InstrumentConfigurationsPage';

test('Instrument Configuration CRUD Operations', async ({ sharedPage }) => {
    const configs = new InstrumentConfigurationsPage(sharedPage);
    await configs.open();

    await configs.createInstrumentConfiguration({
        serialNumber: '12367',
        instrumentType: 'RetroSign GRX',
        environment: 'Development',
    });

    await configs.searchConfiguration('12367');
    await configs.routeConfigurationToTest();

    await configs.searchConfiguration('12367');
});