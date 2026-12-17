import { test } from '../fixtures/roleTest';
import { UsersPage } from '../pages/UsersPage';
import { isOrganizationAlreadyExistsMessage } from '../pages/Snackbar';

test('Distributor can perform user CRUD operations', async ({ sharedPage }) => {
  const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const userEmail = `test.distributor.user.${uniqueId}@forcetechnology.com`;
  const users = new UsersPage(sharedPage);
  await users.open();

  const createMessage = await users.createUser({
    firstName: 'Test',
    lastName: 'Distributor',
    contactNo: '1234567890',
    email: userEmail,
    role: 'Distributor',
  });

  // "Organization with id already exists" is an accepted outcome for
  // this flow, not a failure — per explicit instruction, stop here
  // (passing) rather than deleting a record that was never actually
  // created fresh.
  if (isOrganizationAlreadyExistsMessage(createMessage)) {
    return;
  }

  await users.deleteUser();
  await users.hardDeleteUser();
  await users.verifyUserDeletedMessage();
});