import { expect, Page } from '@playwright/test';

export async function captureSnackbar(
  page: Page,
  previousMessage?: string,
  // 20s, not 10s: this app's API response time varies enough under load
  // that a 10s window produced real, confirmed-live false failures on an
  // otherwise-successful action (one call site had already bumped this
  // locally before this default caught up — see ReportTemplatesPage's
  // permanentlyDeleteTemplate()). expect.poll already retries the check
  // every 100ms within this window, so a slow-but-eventually-successful
  // API call is exactly what this wider window is for.
  timeoutMs: number = 20000
): Promise<string> {
  const snackbar = page.locator('.mat-mdc-snack-bar-label').last();
  let capturedMessage: string | null = null;

  await expect
    .poll(async () => {
      const isVisible = await snackbar.isVisible().catch(() => false);
      if (!isVisible) return false;

      const text = (await snackbar.innerText()).trim();
      if (text && text !== previousMessage) {
        capturedMessage = text; // Store the valid text locally
        return true;
      }
      return false;
    }, { 
      timeout: timeoutMs,
      message: 'Timed out waiting for a new snackbar message to appear.' 
    })
    .toBe(true);

  console.log(`[SNACKBAR] ${capturedMessage}`);
  return capturedMessage!;
}

/**
 * True for the specific "Organization with id already exists" snackbar
 * (and close variants of it). This app can report this on a Contractor /
 * Distributor / User-creation flow when the underlying Organization
 * record already exists server-side — per explicit instruction, this is
 * treated as an acceptable outcome for those CRUD tests, not a failure:
 * callers check this right after createContractor()/createDistributor()/
 * createUser() and return early (passing) rather than continuing on to
 * assert a fresh record was created.
 */
export function isOrganizationAlreadyExistsMessage(message: string | undefined): boolean {
  return !!message && /organization\s+with\s+id\s+already\s+exists/i.test(message);
}
