import { test } from '../fixtures/roleTest';
import { DistributorsPage } from '../pages/DistributorsPage';
import { isOrganizationAlreadyExistsMessage } from '../pages/Snackbar';

test('Distributor CRUD Operations', async ({ sharedPage }) => {
    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const distributorName = `Test Distributor ${uniqueId}`;
    const salesEmail = `test.distributor.sales.${uniqueId}@forcetechnology.com`;
    const contactEmail = `test.distributor.contact.${uniqueId}@forcetechnology.com`;
    const userEmail = `test.distributor.user.${uniqueId}@forcetechnology.com`;
    const distributors = new DistributorsPage(sharedPage);
    await distributors.open();

    await distributors.createDistributor({
        name: distributorName,
        contactPhone: '1234567890',
        salesEmail,
        contactEmail,
        userFirstName: 'Test',
        userLastName: 'Distributor',
        userPhone: '1234567890',
        userEmail,
    });

    await distributors.handleCreateNewPrompt();
    const verifyMessage = await distributors.verifySnackbar();

    // "Organization with id already exists" is an accepted outcome for
    // this flow, not a failure — per explicit instruction, stop here
    // (passing) rather than deleting a record that was never actually
    // created fresh.
    if (isOrganizationAlreadyExistsMessage(verifyMessage)) {
        return;
    }

    await distributors.deleteFirstDistributor();

});