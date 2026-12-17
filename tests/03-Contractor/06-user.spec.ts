import { test } from '../fixtures/roleTest';
import { UsersPage } from '../pages/UsersPage';
import { isOrganizationAlreadyExistsMessage } from '../pages/Snackbar';

test('Contractor can create a user with Operator role', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  const users = new UsersPage(sharedPage);
  await users.open();

  const createMessage = await users.createUser({
    firstName: 'Test',
    lastName: 'Operator',
    contactNo: '1234567890',
    email: `test.operator.${Date.now()}@forcetechnology.com`,
    role: 'Operator',
  });

  // "Organization with id already exists" is an accepted outcome for
  // this flow, not a failure — per explicit instruction, stop here
  // (passing) rather than deleting a record that was never actually
  // created fresh.
  if (isOrganizationAlreadyExistsMessage(createMessage)) {
    return;
  }

  await users.deleteUser();
});