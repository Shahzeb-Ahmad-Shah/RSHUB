import { test, expect } from '../fixtures/roleTest';
import { DashboardPage } from '../pages/DashboardPage';
import { UsersPage } from '../pages/UsersPage';
import { InstrumentsPage } from '../pages/InstrumentsPage';
import { ContractorsPage } from '../pages/ContractorsPage';
import { logComparison, logLoggedInAccount, pageCountIncludingSelf } from '../pages/CompareLog';

const LOGGED_IN_EMAIL = 'ft.distributor_test@teo-intl.com';
const LOGGED_IN_ROLE = 'Distributor';

// The dashboard only refreshes its numbers on demand ("Last Updated" +
// a manual refresh button), so every test here reads the dashboard first,
// refreshes it, and only then navigates to the specific page to compare.
// Every comparison is logged (console + HTML report annotation) via
// logComparison() so the actual dashboard/page values are visible without
// having to dig through the assertion failure alone.
test.describe('Distributor dashboard numbers match their specific pages', () => {
  test.setTimeout(120_000);

  test('Users: dashboard total matches the Users page', async ({ sharedPage }) => {
    logLoggedInAccount(LOGGED_IN_ROLE, LOGGED_IN_EMAIL);

    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    // A Distributor's dashboard has a single "Total Users" card (no
    // per-role breakdown, unlike the Engineer's FT Users section).
    const dashboardUsers = await dashboard.getStatValue('Users', 'Total Users');

    const users = new UsersPage(sharedPage);
    await users.open();

    // The dashboard card counts Active + In-Active only (Invited/pending
    // and Deleted users are excluded from it). The Users page's own grid
    // also excludes the currently logged-in account's own row (you can't
    // manage yourself from that list) while the dashboard counts everyone,
    // so pageCountIncludingSelf() adds that one row back — this is an
    // unfiltered total, so the logged-in Distributor account is always
    // part of it.
    const pageUsers = pageCountIncludingSelf(await users.getActiveAndInactiveTotal(), null, LOGGED_IN_ROLE);
    logComparison('Users - Total', dashboardUsers, pageUsers);
    expect(pageUsers).toBe(dashboardUsers);
  });

  test('Organizations: dashboard total matches the Contractors page', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardContractors = await dashboard.getStatValue('Organizations', 'Total Contractors');

    const contractors = new ContractorsPage(sharedPage);
    await contractors.open();
    const pageContractors = await contractors.getTotalCount();
    logComparison('Organizations - Contractors', dashboardContractors, pageContractors);
    expect(pageContractors).toBe(dashboardContractors);
  });

  test('Instruments: dashboard totals match the Instruments page', async ({ sharedPage }) => {
    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardGrx = await dashboard.getStatValue('Instruments', 'Total GRX');
    const dashboardLtl = await dashboard.getStatValue('Instruments', 'Total LTL 3500');

    // Unlike the Engineer sidebar, a Distributor's "Instruments" nav item
    // is a direct link rather than an expandable menu; openViaDirectLink()
    // opens it that way AND waits for the list call that populates the
    // stat cards, so getStatCount() right after doesn't catch the 0
    // placeholder they render with before that call resolves.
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
