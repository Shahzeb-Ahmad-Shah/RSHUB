import { Locator, Page } from '@playwright/test';

export interface RetryOptions {
  /** How many times to try `action` in total (not "retries" — the count includes the first attempt). Default 3. */
  attempts?: number;
  /** Pause between attempts, in ms. Default 0 (rely on Playwright's own actionability waits). */
  delayMs?: number;
  /** Used only in the error message if every attempt fails. */
  description?: string;
}

/**
 * Runs `action` up to `attempts` times, returning the first success.
 *
 * This app has a handful of proven flaky-step shapes — an Angular
 * re-render swapping out a button right as a click fires, a search
 * result that briefly lags a just-created row, a confirmation toast
 * that's slow to appear when the API is under load — none of which are
 * logic bugs in the test. Each was root-caused live (see the comments at
 * each call site) before being wrapped here; this helper exists so every
 * one of those retries shares the exact same shape instead of each page
 * object hand-rolling its own copy of the loop.
 *
 * This is NOT a substitute for fixing an actual bug: only wrap a step in
 * retryStep()/clickUntilVisible() once you can explain, in a comment at
 * the call site, which specific race or lag it's absorbing.
 */
export async function retryStep<T>(action: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { attempts = 3, delayMs = 0, description = 'step' } = options;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1 && delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`retryStep: "${description}" failed after ${attempts} attempts.`);
}

/**
 * Clicks `trigger` up to `attempts` times until `confirmLocator` becomes
 * visible. The standard fix for a click racing an Angular re-render:
 * confirmed live in this app (RS Hub) that a button can be swapped out
 * mid re-render right as Playwright's click fires, so the click silently
 * lands on nothing and the dialog/menu it should have opened never
 * appears — with no error, since the click itself didn't fail. Re-firing
 * the click after a short wait-for-visible timeout resolves it every
 * time it's been hit live (ReportsPage.shareReport()/deleteReport(),
 * ReportTemplatesPage.clickRowMenuItem()).
 */
export async function actionUntilVisible(
  action: () => Promise<unknown>,
  confirmLocator: Locator,
  options: RetryOptions & { perAttemptTimeoutMs?: number } = {}
): Promise<void> {
  const { attempts = 3, perAttemptTimeoutMs = 5_000, description = 'dialog/menu' } = options;
  let opened = false;
  for (let attempt = 0; attempt < attempts && !opened; attempt++) {
    await action();
    opened = await confirmLocator
      .waitFor({ state: 'visible', timeout: perAttemptTimeoutMs })
      .then(() => true)
      .catch(() => false);
  }
  if (!opened) {
    throw new Error(`actionUntilVisible: "${description}" did not appear after ${attempts} attempts.`);
  }
}

/** Convenience wrapper of actionUntilVisible() for the common case: the action is a single click. */
export async function clickUntilVisible(
  trigger: Locator,
  confirmLocator: Locator,
  options: RetryOptions & { perAttemptTimeoutMs?: number } = {}
): Promise<void> {
  return actionUntilVisible(() => trigger.click(), confirmLocator, options);
}

/**
 * Best-effort close of a still-open mat-dialog — used after a create
 * flow reports the record already exists server-side (see
 * Snackbar.isOrganizationAlreadyExistsMessage()) and the dialog is left
 * open rather than auto-closing. Tries a couple of common Angular
 * Material close controls, then falls back to Escape; never throws, so a
 * caller can call this unconditionally without it masking the real
 * outcome (the already-exists snackbar) with a dialog-close error.
 */
export async function dismissDialogIfOpen(page: Page): Promise<void> {
  const dialog = page.locator("mat-dialog-container").last();
  const isOpen = await dialog.isVisible().catch(() => false);
  if (!isOpen) return;

  const closeControl = dialog
    .locator('[mat-dialog-close], button:has-text("Cancel"), button:has-text("CANCEL"), button:has-text("Close")')
    .first();
  if (await closeControl.isVisible().catch(() => false)) {
    await closeControl.click().catch(() => {});
  } else {
    await page.keyboard.press("Escape").catch(() => {});
  }
}
