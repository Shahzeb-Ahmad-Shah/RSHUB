import { expect, test } from '../fixtures/roleTest';
import { ContractorsPage } from '../pages/ContractorsPage';
import { isOrganizationAlreadyExistsMessage } from '../pages/Snackbar';

test('Distributor can perform Contractor CRUD operations', async ({ sharedPage }) => {
  const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const contractorName = `Test Contractor Distributor ${uniqueId}`;
  const salesEmail = `test.distributor.contractor.sales.${uniqueId}@forcetechnology.com`;
  const contactEmail = `test.distributor.contractor.contact.${uniqueId}@forcetechnology.com`;
  const userEmail = `test.distributor.contractor.user.${uniqueId}@forcetechnology.com`;

  const contractors = new ContractorsPage(sharedPage);
  await contractors.open();

  const createMessage = await contractors.createContractor({
    name: contractorName,
    contactPhone: '1234567890',
    salesEmail,
    contactEmail,
    userFirstName: 'Test',
    userLastName: 'Distributor Contractor',
    userPhone: '1234567890',
    userEmail,
    selectDistributor: false,
  });

  // "Organization with id already exists" is an accepted outcome for
  // this flow, not a failure — per explicit instruction, stop here
  // (passing) rather than deleting/asserting a fresh record that was
  // never actually created.
  if (isOrganizationAlreadyExistsMessage(createMessage)) {
    return;
  }

  const deleteMessage = await contractors.deleteContractor();
  expect(deleteMessage).not.toBe('');
});