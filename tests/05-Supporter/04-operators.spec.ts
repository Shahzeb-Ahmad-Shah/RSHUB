import { expect, test } from '../fixtures/roleTest';
import { OperatorsPage } from '../pages/OperatorsPage';

test('Operator CRUD Operations', async ({ sharedPage }) => {
  test.setTimeout(60_000);

  const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `test.operator.${uniqueId}@forcetechnology.com`;

  // The Last Name field silently strips anything from the first digit
  // onward (an Angular validator restricts it to letters), so a
  // uniqueId can't live there the way it does in the email — same
  // reason ContractorsPage/DistributorsPage use a plain static
  // 'Test Contractor'/'Test Distributor' name and keep uniqueness only
  // in the email.
  const operators = new OperatorsPage(sharedPage);
  await operators.open();

  // Defensive cleanup: an earlier run of this test that failed between
  // creating and deleting its "Test Operator" row (a real occurrence
  // during earlier debugging of this suite) leaves that row behind, which
  // inflates every later Operators count comparison — including the
  // dashboard cross-check in 05-dashboard.spec.ts. Clear any leftover
  // before creating a fresh one so this test is self-healing instead of
  // compounding the problem run after run.
  await operators.deleteIfExists('Test Operator');

  await operators.createOperator({
    firstName: 'Test',
    lastName: 'Operator',
    phone: '1234567890',
    email,
  });

  try {
    const deleteMessage = await operators.deleteOperator('Test Operator');
    expect(deleteMessage?.toLowerCase()).toContain('delete');
  } catch (error) {
    // Don't leave the row behind for later tests to trip over just
    // because this assertion/step failed — best-effort retry before
    // surfacing the original failure.
    await operators.deleteIfExists('Test Operator').catch(() => {});
    throw error;
  }
});
