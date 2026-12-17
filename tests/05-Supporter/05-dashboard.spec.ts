import { test, expect } from '../fixtures/roleTest';
import { DashboardPage } from '../pages/DashboardPage';
import { OperatorsPage } from '../pages/OperatorsPage';
import { InstrumentsPage } from '../pages/InstrumentsPage';
import { logComparison, logLoggedInAccount } from '../pages/CompareLog';

const LOGGED_IN_EMAIL = 'ft.supporter_test@teo-intl.com';
const LOGGED_IN_ROLE = 'Supporter';

// The dashboard only refreshes its numbers on demand ("Last Updated" +
// a manual refresh button), so every test here reads the dashboard first,
// refreshes it, and only then navigates to the specific page to compare.
// Every comparison is logged (console + HTML report annotation) via
// logComparison() so the actual dashboard/page values are visible without
// having to dig through the assertion failure alone.
//
// Unlike the Engineer/Distributor/Contractor dashboard suites, no
// pageCountIncludingSelf() adjustment is needed here: a Supporter is not
// itself an Operator, so the logged-in account never appears in the
// Operators list being compared against.
test.describe('Supporter dashboard numbers match their specific pages', () => {
  test.setTimeout(120_000);

  test('Organizations: dashboard total matches the Operators page', async ({ sharedPage }) => {
    logLoggedInAccount(LOGGED_IN_ROLE, LOGGED_IN_EMAIL);

    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardOperators = await dashboard.getStatValue('Organizations', 'Total Operators');

    const operators = new OperatorsPage(sharedPage);
    await operators.open();

    // Same Active + In-Active convention as every other dashboard card in
    // this app (Invited/pending and Deleted rows are excluded from it).
    const pageOperators = await operators.getActiveAndInactiveTotal();
    logComparison('Organizations - Operators', dashboardOperators, pageOperators);
    expect(pageOperators).toBe(dashboardOperators);
  });

  test('Instruments: dashboard totals match the Instruments page', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardGrx = await dashboard.getStatValue('Instruments', 'Total GRX');
    const dashboardLtl = await dashboard.getStatValue('Instruments', 'Total LTL 3500');

    // A Supporter's "Instruments" nav item is a direct link rather than
    // an expandable menu; openViaDirectLink() opens it that way AND waits
    // for the list call that populates the stat cards, so getStatCount()
    // right after doesn't catch the 0 placeholder they render with before
    // that call resolves. Unlike the other roles' dashboard suites, this
    // only checks the combined total: a Supporter's Instruments page has
    // no "Filter" panel (confirmed live — see 02-instrument.spec.ts), so
    // there's no filterByInstrumentType() to isolate GRX vs LTL3500 with.
    const instruments = new InstrumentsPage(sharedPage);
    await instruments.openViaDirectLink();

    const pageTotal = await instruments.getStatCount('Instruments');
    logComparison('Instruments - Total (GRX+LTL)', dashboardGrx + dashboardLtl, pageTotal);
    expect(pageTotal).toBe(dashboardGrx + dashboardLtl);
  });
});
