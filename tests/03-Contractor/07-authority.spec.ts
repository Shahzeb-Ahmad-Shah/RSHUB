import { test } from '../fixtures/roleTest';
import { AuthoritiesPage } from '../pages/AuthoritiesPage';

test('Authority CRUD Operations', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  const authorities = new AuthoritiesPage(sharedPage);
  const authorityName = `Test Authority ${Date.now()}`.slice(0, 30);

  await authorities.open();

  await authorities.createAuthority({
    name: authorityName,
    phoneNumber: '1234567890',
    email: `test.authority.${Date.now()}@forcetechnology.com`,
  });

  await authorities.deleteAuthority(authorityName);
});