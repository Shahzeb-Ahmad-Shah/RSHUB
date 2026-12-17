import { test, expect } from '../fixtures/roleTest';
import { DashboardPage } from '../pages/DashboardPage';
import { UsersPage } from '../pages/UsersPage';
import { InstrumentsPage } from '../pages/InstrumentsPage';
import { DistributorsPage } from '../pages/DistributorsPage';
import { ContractorsPage } from '../pages/ContractorsPage';
import { logComparison, logLoggedInAccount, pageCountIncludingSelf } from '../pages/CompareLog';

const LOGGED_IN_EMAIL = 'ft.engineer_test@teo-intl.com';
const LOGGED_IN_ROLE = 'Engineer';

// The dashboard only refreshes its numbers on demand ("Last Updated" +
// a manual refresh button), so every test here reads the dashboard first,
// refreshes it, and only then navigates to the specific page to compare —
// matching what a person would actually do to sanity-check the numbers.
// Every comparison is logged (console + HTML report annotation) via
// logComparison() so the actual dashboard/page values are visible without
// having to dig through the assertion failure alone.
test.describe('Engineer dashboard numbers match their specific pages', () => {
  test.setTimeout(120_000);

  test('FT Users: dashboard role breakdown matches the FT Users page', async ({ sharedPage }) => {
    logLoggedInAccount(LOGGED_IN_ROLE, LOGGED_IN_EMAIL);

    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardEngineers = await dashboard.getStatValue('FT Users', 'TOTAL ENGINEERS');
    const dashboardSupporters = await dashboard.getStatValue('FT Users', 'TOTAL SUPPORTERS');
    const dashboardSalespersons = await dashboard.getStatValue('FT Users', 'TOTAL SALES PERSONS');

    const users = new UsersPage(sharedPage);
    await users.open();

    // The dashboard's per-role cards only count Active + In-Active users
    // (Invited/pending and Deleted users are excluded), so that's the same
    // breakdown reconstructed here rather than comparing to the page's
    // unfiltered "FT Users (N)" total. The FT Users page's own grid also
    // excludes the currently logged-in account's own row (you can't manage
    // yourself from that list) while the dashboard counts everyone, so
    // pageCountIncludingSelf() adds that one row back for the Engineer
    // metric — the role this suite is logged in as.
    const pageEngineers = pageCountIncludingSelf(
      await users.getActiveAndInactiveTotal('Engineer'),
      'Engineer',
      LOGGED_IN_ROLE,
    );
    logComparison('FT Users - Engineer', dashboardEngineers, pageEngineers);

    const pageSupporters = pageCountIncludingSelf(
      await users.getActiveAndInactiveTotal('Supporter'),
      'Supporter',
      LOGGED_IN_ROLE,
    );
    logComparison('FT Users - Supporter', dashboardSupporters, pageSupporters);

    const pageSalespersons = pageCountIncludingSelf(
      await users.getActiveAndInactiveTotal('Salesperson'),
      'Salesperson',
      LOGGED_IN_ROLE,
    );
    logComparison('FT Users - Salesperson', dashboardSalespersons, pageSalespersons);

    expect(pageEngineers).toBe(dashboardEngineers);
    expect(pageSupporters).toBe(dashboardSupporters);
    expect(pageSalespersons).toBe(dashboardSalespersons);
  });

  test('Organizations: dashboard totals match the Distributors and Contractors pages', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardDistributors = await dashboard.getStatValue('Organizations', 'Total Distributors');
    const dashboardContractors = await dashboard.getStatValue('Organizations', 'Total Contractors');

    const distributors = new DistributorsPage(sharedPage);
    await distributors.open();
    const pageDistributors = await distributors.getTotalCount();
    logComparison('Organizations - Distributors', dashboardDistributors, pageDistributors);

    const contractors = new ContractorsPage(sharedPage);
    await contractors.open();
    const pageContractors = await contractors.getTotalCount();
    logComparison('Organizations - Contractors', dashboardContractors, pageContractors);

    expect(pageDistributors).toBe(dashboardDistributors);
    expect(pageContractors).toBe(dashboardContractors);
  });

  test('Instruments: dashboard totals match the Instruments page', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardGrx = await dashboard.getStatValue('Instruments', 'Total GRX');
    const dashboardLtl = await dashboard.getStatValue('Instruments', 'Total LTL 3500');

    const instruments = new InstrumentsPage(sharedPage);
    await instruments.open();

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
