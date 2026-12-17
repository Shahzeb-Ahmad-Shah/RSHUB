import { test, expect } from '../fixtures/roleTest';
import { DashboardPage } from '../pages/DashboardPage';
import { UsersPage } from '../pages/UsersPage';
import { InstrumentsPage } from '../pages/InstrumentsPage';
import { logComparison, logLoggedInAccount, pageCountIncludingSelf } from '../pages/CompareLog';

const LOGGED_IN_EMAIL = 'ft.contractor_test@teo-intl.com';
const LOGGED_IN_ROLE = 'Contractor';

// The dashboard only refreshes its numbers on demand ("Last Updated" +
// a manual refresh button), so every test here reads the dashboard first,
// refreshes it, and only then navigates to the specific page to compare.
// Every comparison is logged (console + HTML report annotation) via
// logComparison() so the actual dashboard/page values are visible without
// having to dig through the assertion failure alone.
//
// A Contractor's dashboard has no Organizations section (their sidebar has
// an Organizations link, but the dashboard itself doesn't summarize it),
// so only Users and Instruments are covered here.
test.describe('Contractor dashboard numbers match their specific pages', () => {
  test.setTimeout(120_000);

  test('Users: dashboard role breakdown matches the Users page', async ({ sharedPage }) => {
    logLoggedInAccount(LOGGED_IN_ROLE, LOGGED_IN_EMAIL);

    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardContractors = await dashboard.getStatValue('Users', 'TOTAL CONTRACTORS');
    const dashboardOperators = await dashboard.getStatValue('Users', 'TOTAL OPERATORS');

    const users = new UsersPage(sharedPage);
    await users.open();

    // The dashboard's per-role cards only count Active + In-Active users
    // (Invited/pending and Deleted users are excluded). The Users page's
    // own grid also excludes the currently logged-in account's own row
    // (you can't manage yourself from that list) while the dashboard
    // counts everyone, so pageCountIncludingSelf() adds that one row back
    // for the Contractor metric — the role this suite is logged in as.
    const pageContractors = pageCountIncludingSelf(
      await users.getActiveAndInactiveTotal('Contractor'),
      'Contractor',
      LOGGED_IN_ROLE,
    );
    logComparison('Users - Contractor', dashboardContractors, pageContractors);

    const pageOperators = pageCountIncludingSelf(
      await users.getActiveAndInactiveTotal('Operator'),
      'Operator',
      LOGGED_IN_ROLE,
    );
    logComparison('Users - Operator', dashboardOperators, pageOperators);

    expect(pageContractors).toBe(dashboardContractors);
    expect(pageOperators).toBe(dashboardOperators);
  });

  test('Instruments: dashboard totals match the Instruments page', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardGrx = await dashboard.getStatValue('Instruments', 'Total GRX');
    const dashboardLtl = await dashboard.getStatValue('Instruments', 'Total LTL 3500');

    // A Contractor's "Instruments" nav item is a direct link rather than
    // an expandable menu; openViaDirectLink() opens it that way AND waits
    // for the list call that populates the stat cards, so getStatCount()
    // right after doesn't catch the 0 placeholder they render with before
    // that call resolves.
    const instruments = new InstrumentsPage(sharedPage);
    await instruments.openViaDirectLink();

    const pageTotal = await instruments.getStatCount('Instruments');
    logComparison('Instruments - Total (GRX+LTL)', dashboardGrx + dashboardLtl, pageTotal);
    expect(pageTotal).toBe(dashboardGrx + dashboardLtl);

    await instruments.filterByInstrumentType('RetroSign GRX');
    const pageGrx = await instruments.getStatCount('Instruments');
    logComparison('Instruments - GRX', dashboardGrx, pageGrx);
    expect(pageGrx).toBe(dashboardGrx);

    await instruments.filterByInstrumentType('LTL3500');
    const pageLtl = await instruments.getStatCount('Instruments');
    logComparison('Instruments - LTL3500', dashboardLtl, pageLtl);
    expect(pageLtl).toBe(dashboardLtl);

    // Leave the shared grid back in its default state for the next test.
    await instruments.filterByInstrumentType('All');
  });
});
