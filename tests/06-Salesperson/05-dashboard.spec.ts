import { test, expect } from '../fixtures/roleTest';
import { DashboardPage } from '../pages/DashboardPage';
import { DistributorsPage } from '../pages/DistributorsPage';
import { ContractorsPage } from '../pages/ContractorsPage';
import { InstrumentsPage } from '../pages/InstrumentsPage';
import { logComparison, logLoggedInAccount } from '../pages/CompareLog';

const LOGGED_IN_EMAIL = 'ft.salesperson_test@teo-intl.com';
const LOGGED_IN_ROLE = 'Salesperson';

// The dashboard only refreshes its numbers on demand ("Last Updated" +
// a manual refresh button), so every test here reads the dashboard first,
// refreshes it, and only then navigates to the specific page to compare.
// Every comparison is logged (console + HTML report annotation) via
// logComparison() so the actual dashboard/page values are visible without
// having to dig through the assertion failure alone.
//
// Unlike the Engineer/Distributor/Contractor dashboard suites, no
// pageCountIncludingSelf() adjustment is needed here: a Salesperson is not
// itself a Distributor or a Contractor, so the logged-in account never
// appears in either organizations list being compared against.
test.describe('Salesperson dashboard numbers match their specific pages', () => {
  test.setTimeout(120_000);

  test('Organizations: dashboard totals match the Distributors and Contractors pages', async ({ sharedPage }) => {
    logLoggedInAccount(LOGGED_IN_ROLE, LOGGED_IN_EMAIL);

    const dashboard = new DashboardPage(sharedPage);
    await dashboard.open();
    await dashboard.refresh();

    const dashboardDistributors = await dashboard.getStatValue('Organizations', 'Total Distributors');
    const dashboardContractors = await dashboard.getStatValue('Organizations', 'Total Contractors');

    const distributors = new DistributorsPage(sharedPage);
    await distributors.open();
    const pageDistributors = await distributors.getTotalCount();
    logComparison('Organizations - Distributors', dashboardDistributors, pageDistributors);
    expect(pageDistributors).toBe(dashboardDistributors);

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

    // A Salesperson's "Instruments" nav item is a direct link rather than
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
