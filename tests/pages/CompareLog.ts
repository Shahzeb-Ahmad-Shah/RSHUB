import { test } from '@playwright/test';

/**
 * Logs one dashboard-vs-page number comparison to the console (prefixed so
 * it's easy to grep out of CI output) and attaches it to the Playwright
 * HTML report as a test annotation, so the actual values under test are
 * visible on the report itself, next to the test title, without having to
 * open stdout.
 */
export function logComparison(label: string, dashboardValue: number, pageValue: number): void {
  const match = dashboardValue === pageValue;
  const line = `${label}: dashboard=${dashboardValue}  page=${pageValue}  ${match ? 'MATCH' : 'MISMATCH'}`;
  console.log(`[DASHBOARD-COMPARE] ${line}`);
  test.info().annotations.push({
    type: match ? 'compare' : 'compare-mismatch',
    description: line,
  });
}

/**
 * Notes which account this test is logged in as. That account is a real
 * user of the system, so it is itself one of the users counted in both the
 * dashboard card and the specific page's total compared above — this just
 * surfaces that fact in the console/report instead of leaving it implicit.
 */
export function logLoggedInAccount(role: string, email: string): void {
  const line = `Logged in as ${email} (${role}) — this account is itself one of the users counted above.`;
  console.log(`[DASHBOARD-COMPARE] ${line}`);
  test.info().annotations.push({ type: 'logged-in-account', description: line });
}

/**
 * The Users/FT Users page's own grid excludes the currently logged-in
 * account's own row — you can't manage yourself from that list — while the
 * dashboard's stat cards are a backend count that includes every user,
 * including yourself. So whenever the role being counted is the role
 * currently logged in (or the count is an unfiltered total, which
 * necessarily includes yourself too), the page-side filtered count is
 * short by exactly the one row for your own account. This adds it back so
 * the comparison is apples-to-apples instead of flagging a false mismatch.
 *
 * `role` is the role the page count was filtered to (null for an
 * unfiltered/total count, e.g. a Distributor's single "Total Users" card).
 */
export function pageCountIncludingSelf(pageCount: number, role: string | null, loggedInRole: string): number {
  const selfIsInThisCount = role === null || role.toLowerCase() === loggedInRole.toLowerCase();
  return selfIsInThisCount ? pageCount + 1 : pageCount;
}
