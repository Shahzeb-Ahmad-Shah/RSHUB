import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { currentEnv, currentEnvName } from '../tests/config/environments';

type TestStatus = TestResult['status'] | 'didNotRun';
type Outcome = 'expected' | 'unexpected' | 'flaky' | 'skipped' | 'didNotRun';

interface AnnotationRecord {
  type: string;
  description: string;
}

interface TestRecord {
  id: string;
  title: string;
  describe: string;
  file: string;
  line: number;
  role: string;
  project: string;
  status: TestStatus;
  outcome: Outcome;
  duration: number;
  retry: number;
  startTime?: string;
  errorMessage?: string;
  errorStack?: string;
  annotations: AnnotationRecord[];
  envFlaky?: boolean;
  envFlakyReason?: string;
}

interface RoleSummary {
  role: string;
  passed: number;
  failed: number;
  skipped: number;
  didNotRun: number;
  flaky: number;
  total: number;
}

interface ComparisonRow {
  role: string;
  testTitle: string;
  label: string;
  dashboardValue: number;
  pageValue: number;
  match: boolean;
}

interface LoggedInAccount {
  role: string;
  email: string;
}

const COMPARE_LINE = /^(.*?):\s*dashboard=(-?\d+)\s+page=(-?\d+)\s+(MATCH|MISMATCH)\s*$/;
const LOGGED_IN_LINE = /^Logged in as (\S+)\s*\((.+?)\)/;

// Failure signatures that, from experience running this suite, indicate the
// environment (slow network, slow API round trips, a background request
// still in flight) rather than a genuine logic/assertion bug. These are
// timeout-class errors on shared/pre-existing code paths that intermittently
// take longer than the configured wait, not a mismatch in expected values.
// Order matters: more specific patterns are checked before the generic
// "Timeout Xms exceeded" catch-all so the reported reason is as precise as
// possible.
const FLAKINESS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /Timed out waiting for (a )?new snackbar message/i,
    reason: 'Snackbar wait timeout — the confirmation toast took longer than the wait window (often a slow API round trip), not a logic bug',
  },
  {
    pattern: /networkidle/i,
    reason: 'networkidle timeout — the page kept firing background requests past the wait window',
  },
  {
    pattern: /page\.goto:?[\s\S]*?Timeout \d+ms exceeded/i,
    reason: 'Navigation (page.goto) timeout — likely a slow page load in this run',
  },
  {
    pattern: /waitForLoadState[\s\S]*?Timeout \d+ms exceeded/i,
    reason: 'waitForLoadState timeout — the page never settled to the expected load state in time',
  },
  {
    pattern: /waitForResponse[\s\S]*?Timeout \d+ms exceeded/i,
    reason: 'waitForResponse timeout — the awaited API call was slow to respond',
  },
  {
    pattern: /net::ERR_/i,
    reason: 'Network-level error (net::ERR_*) — likely a transient connectivity hiccup',
  },
  {
    pattern: /Timeout \d+ms exceeded/i,
    reason: 'Generic Playwright timeout — commonly caused by slow environment/response times rather than a logic bug',
  },
];

function classifyFlakiness(errorMessage?: string, errorStack?: string): { envFlaky: boolean; envFlakyReason?: string } {
  const text = `${errorMessage ?? ''}\n${errorStack ?? ''}`;
  if (!text.trim()) {
    return { envFlaky: false };
  }
  for (const { pattern, reason } of FLAKINESS_PATTERNS) {
    if (pattern.test(text)) {
      return { envFlaky: true, envFlakyReason: reason };
    }
  }
  return { envFlaky: false };
}

export default class SummaryReporter implements Reporter {
  private records = new Map<string, TestRecord>();
  private discovered = new Map<string, { title: string; describe: string; file: string; line: number; role: string; project: string }>();
  private startTime = 0;
  private startedAt = new Date();
  private config?: FullConfig;
  // Which environment this run's baseURL/logins actually came from (see
  // tests/config/environments.ts) — surfaced in both the console output
  // and the HTML report so a dev run is never mistaken for a test run.
  private readonly environment = { name: currentEnvName, baseURL: currentEnv.baseURL };

  onBegin(config: FullConfig, suite: Suite) {
    this.config = config;
    this.startTime = Date.now();
    this.startedAt = new Date();

    console.log(`\n🌐 Environment: ${this.environment.name.toUpperCase()}  (${this.environment.baseURL})\n`);

    for (const test of suite.allTests()) {
      const file = test.location.file;
      const titlePath = test.titlePath();
      // titlePath: [root, project, ...describe blocks, test title]
      const project = test.parent?.project()?.name ?? titlePath[1] ?? 'default';
      this.discovered.set(test.id, {
        title: test.title,
        describe: titlePath.slice(2, -1).join(' › '),
        file,
        line: test.location.line,
        role: this.roleFromFile(file),
        project,
      });
    }
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const meta = this.discovered.get(test.id) ?? {
      title: test.title,
      describe: '',
      file: test.location.file,
      line: test.location.line,
      role: this.roleFromFile(test.location.file),
      project: test.parent?.project()?.name ?? 'default',
    };

    const firstError = result.errors[0] ?? result.error;
    const outcome: Outcome = test.outcome();
    const isFailureStatus = result.status === 'failed' || result.status === 'timedOut' || result.status === 'interrupted';
    const { envFlaky, envFlakyReason } = isFailureStatus
      ? classifyFlakiness(firstError?.message, firstError?.stack)
      : { envFlaky: false, envFlakyReason: undefined };

    this.records.set(test.id, {
      id: test.id,
      title: meta.title,
      describe: meta.describe,
      file: meta.file,
      line: meta.line,
      role: meta.role,
      project: meta.project,
      status: result.status,
      outcome,
      duration: result.duration,
      retry: result.retry,
      startTime: result.startTime ? result.startTime.toISOString() : undefined,
      errorMessage: firstError?.message,
      errorStack: firstError?.stack,
      annotations: result.annotations
        .filter((a) => !!a.description)
        .map((a) => ({ type: a.type, description: a.description! })),
      envFlaky,
      envFlakyReason,
    });

    // Surface the flakiness classification in the terminal/log output as the
    // run happens, not just in the HTML report, so it's visible alongside
    // Playwright's own 'list' reporter output during `npx playwright test`.
    if (isFailureStatus && envFlaky) {
      const fullTitle = meta.describe ? `${meta.describe} › ${meta.title}` : meta.title;
      console.log(
        `\n⚠️  [possible environment flakiness] ${meta.role} › ${fullTitle}\n` +
          `    ${envFlakyReason}\n` +
          `    This looks like a timing/network issue rather than a logic bug — re-run to confirm before treating it as a real failure.\n`,
      );
    }
  }

  async onExit() {
    const totalDurationMs = Date.now() - this.startTime;
    const finishedAt = new Date();

    const counts = { passed: 0, failed: 0, skipped: 0, didNotRun: 0, flaky: 0 };
    const roleMap = new Map<string, RoleSummary>();
    const failedTests: TestRecord[] = [];
    const comparisons: ComparisonRow[] = [];
    const loggedInAccounts = new Map<string, LoggedInAccount>();

    const ensureRole = (role: string) => {
      if (!roleMap.has(role)) {
        roleMap.set(role, { role, passed: 0, failed: 0, skipped: 0, didNotRun: 0, flaky: 0, total: 0 });
      }
      return roleMap.get(role)!;
    };

    const allTests: TestRecord[] = [];

    for (const [id, meta] of this.discovered) {
      const record = this.records.get(id);
      const role = ensureRole(meta.role);
      role.total += 1;

      if (!record) {
        counts.didNotRun += 1;
        role.didNotRun += 1;
        allTests.push({
          id,
          title: meta.title,
          describe: meta.describe,
          file: meta.file,
          line: meta.line,
          role: meta.role,
          project: meta.project,
          status: 'didNotRun',
          outcome: 'didNotRun',
          duration: 0,
          retry: 0,
          annotations: [],
        });
        continue;
      }

      allTests.push(record);

      if (record.status === 'passed') {
        counts.passed += 1;
        role.passed += 1;
        if (record.outcome === 'flaky') {
          counts.flaky += 1;
          role.flaky += 1;
        }
      } else if (record.status === 'failed' || record.status === 'timedOut' || record.status === 'interrupted') {
        counts.failed += 1;
        role.failed += 1;
        failedTests.push(record);
      } else {
        counts.skipped += 1;
        role.skipped += 1;
      }

      // Pull out the structured dashboard-vs-page comparisons and the
      // logged-in-account notes that tests/pages/CompareLog.ts pushes as
      // test annotations, so the report can surface the actual numbers
      // under test rather than just pass/fail.
      for (const annotation of record.annotations) {
        if (annotation.type === 'compare' || annotation.type === 'compare-mismatch') {
          const match = COMPARE_LINE.exec(annotation.description);
          if (match) {
            comparisons.push({
              role: record.role,
              testTitle: record.title,
              label: match[1],
              dashboardValue: Number(match[2]),
              pageValue: Number(match[3]),
              match: match[4] === 'MATCH',
            });
          }
        } else if (annotation.type === 'logged-in-account') {
          const match = LOGGED_IN_LINE.exec(annotation.description);
          if (match) {
            loggedInAccounts.set(match[2], { email: match[1], role: match[2] });
          }
        }
      }
    }

    allTests.sort((a, b) => a.role.localeCompare(b.role) || a.title.localeCompare(b.title));

    // Print a consolidated flakiness summary to the terminal at the end of
    // the run, splitting failures that match a known environment-flakiness
    // signature from failures that look like genuine bugs, so the console
    // log tells the same story as the HTML report's badges.
    const envFlakyFailures = failedTests.filter((t) => t.envFlaky);
    const genuineFailures = failedTests.filter((t) => !t.envFlaky);
    if (failedTests.length) {
      console.log('\n' + '─'.repeat(70));
      console.log(`Failure summary: ${failedTests.length} failed (${envFlakyFailures.length} likely environment flakiness, ${genuineFailures.length} likely genuine)`);
      if (envFlakyFailures.length) {
        console.log('\n⚠️  Likely environment flakiness (timeout/network-class — re-run to confirm):');
        for (const t of envFlakyFailures) {
          const fullTitle = t.describe ? `${t.describe} › ${t.title}` : t.title;
          console.log(`   - [${t.role}] ${fullTitle} — ${t.envFlakyReason}`);
        }
      }
      if (genuineFailures.length) {
        console.log('\n❌ Other failures (review these first):');
        for (const t of genuineFailures) {
          const fullTitle = t.describe ? `${t.describe} › ${t.title}` : t.title;
          console.log(`   - [${t.role}] ${fullTitle}`);
        }
      }
      console.log('─'.repeat(70) + '\n');
    }

    const total = this.discovered.size;
    const reportDirectory = path.resolve('playwright-report');

    fs.mkdirSync(reportDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(reportDirectory, 'summary.html'),
      this.createHtml({
        counts,
        total,
        roles: [...roleMap.values()],
        failedTests,
        totalDurationMs,
        allTests,
        comparisons,
        loggedInAccounts: [...loggedInAccounts.values()],
        startedAt: this.startedAt,
        finishedAt,
        environment: this.environment,
      }),
    );
    console.log(`🌐 Ran against ${this.environment.name.toUpperCase()} (${this.environment.baseURL}) — report: ${path.join(reportDirectory, 'summary.html')}`);
  }

  private roleFromFile(filePath: string): string {
    const segments = filePath.split(path.sep);
    const match = segments.find((segment) => /^\d+-/.test(segment));
    return match ? match.replace(/^\d+-/, '') : 'Other';
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    const seconds = ms / 1000;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    const minutes = Math.floor(seconds / 60);
    const remSeconds = Math.round(seconds % 60);
    return `${minutes}m ${remSeconds}s`;
  }

  private formatDateTime(date: Date): string {
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  private environmentInfo(): Array<{ label: string; value: string }> {
    const config = this.config;
    const projects = config?.projects ?? [];
    const baseURL =
      projects.find((p) => (p.use as { baseURL?: string } | undefined)?.baseURL)?.use &&
      ((projects.find((p) => (p.use as { baseURL?: string } | undefined)?.baseURL)!.use as { baseURL?: string }).baseURL);

    let playwrightVersion = 'unknown';
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      playwrightVersion = require('@playwright/test/package.json').version;
    } catch {
      /* best effort */
    }

    return [
      { label: 'Base URL', value: baseURL ?? process.env.BASE_URL ?? 'not set' },
      { label: 'Workers', value: String(config?.workers ?? 'n/a') },
      { label: 'Retries', value: String(projects[0]?.retries ?? 0) },
      { label: 'CI', value: process.env.CI ? 'yes' : 'no' },
      { label: 'Playwright', value: playwrightVersion },
      { label: 'Node', value: process.version },
      { label: 'OS', value: `${os.type()} ${os.release()} (${os.arch()})` },
      { label: 'Projects', value: projects.length ? projects.map((p) => p.name).join(', ') : 'n/a' },
    ];
  }

  private createHtml(data: {
    counts: { passed: number; failed: number; skipped: number; didNotRun: number; flaky: number };
    total: number;
    roles: RoleSummary[];
    failedTests: TestRecord[];
    totalDurationMs: number;
    allTests: TestRecord[];
    comparisons: ComparisonRow[];
    loggedInAccounts: LoggedInAccount[];
    startedAt: Date;
    finishedAt: Date;
    environment: { name: string; baseURL: string };
  }) {
    const { counts, total, roles, failedTests, totalDurationMs, allTests, comparisons, loggedInAccounts, startedAt, finishedAt, environment } = data;
    const envLabel = environment.name.toUpperCase();
    const envClass = environment.name === 'dev' ? 'dev' : 'test';

    const passedPercentage = total ? Math.round((counts.passed / total) * 100) : 0;
    const failedPercentage = total ? Math.round((counts.failed / total) * 100) : 0;
    const skippedPercentage = total ? Math.round((counts.skipped / total) * 100) : 0;
    const didNotRunPercentage = total ? Math.round((counts.didNotRun / total) * 100) : 0;
    const passedDegrees = total ? (counts.passed / total) * 360 : 0;
    const failedDegrees = total ? (counts.failed / total) * 360 : 0;
    const skippedDegrees = total ? (counts.skipped / total) * 360 : 0;
    const didNotRunDegrees = total ? (counts.didNotRun / total) * 360 : 0;
    const chartBackground = total
      ? `conic-gradient(var(--passed) 0deg ${passedDegrees}deg, var(--failed) ${passedDegrees}deg ${passedDegrees + failedDegrees}deg, var(--skipped) ${passedDegrees + failedDegrees}deg ${passedDegrees + failedDegrees + skippedDegrees}deg, var(--did-not-run) ${passedDegrees + failedDegrees + skippedDegrees}deg ${passedDegrees + failedDegrees + skippedDegrees + didNotRunDegrees}deg)`
      : 'var(--track)';

    const overallPassed = total > 0 && counts.failed === 0;
    const faviconEmoji = counts.failed > 0 ? '🔴' : total === 0 ? '⚪' : '🟢';
    const favicon = `data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22><text y=%2213%22 font-size=%2214%22>${faviconEmoji}</text></svg>`;

    const roleCards = roles
      .sort((a, b) => a.role.localeCompare(b.role))
      .map((role) => {
        const rolePassPct = role.total ? Math.round((role.passed / role.total) * 100) : 0;
        const roleFailPct = role.total ? Math.round((role.failed / role.total) * 100) : 0;
        const roleSkipPct = role.total ? Math.round((role.skipped / role.total) * 100) : 0;
        const roleDnrPct = role.total ? Math.round((role.didNotRun / role.total) * 100) : 0;
        const statusClass = role.failed > 0 ? 'role-failed' : role.total === 0 ? 'role-empty' : 'role-passed';
        return `
        <article class="role-card ${statusClass}">
          <div class="role-heading">
            <h3>${this.escapeHtml(role.role)}</h3>
            <span class="role-pill">${role.total} tests</span>
          </div>
          <div class="role-track" role="img" aria-label="${role.passed} passed, ${role.failed} failed, ${role.skipped} skipped, ${role.didNotRun} did not run">
            <span class="role-seg role-seg-passed" style="width:${rolePassPct}%"></span>
            <span class="role-seg role-seg-failed" style="width:${roleFailPct}%"></span>
            <span class="role-seg role-seg-skipped" style="width:${roleSkipPct}%"></span>
            <span class="role-seg role-seg-dnr" style="width:${roleDnrPct}%"></span>
          </div>
          <div class="role-stats">
            <span><strong>${role.passed}</strong> passed</span>
            <span><strong>${role.failed}</strong> failed</span>
            <span><strong>${role.skipped}</strong> skipped</span>
            <span><strong>${role.didNotRun}</strong> did not run</span>
            ${role.flaky ? `<span><strong>${role.flaky}</strong> flaky</span>` : ''}
          </div>
        </article>`;
      })
      .join('');

    const statusMeta: Record<string, { label: string; cls: string }> = {
      passed: { label: 'Passed', cls: 'badge-passed' },
      failed: { label: 'Failed', cls: 'badge-failed' },
      timedOut: { label: 'Timed out', cls: 'badge-failed' },
      interrupted: { label: 'Interrupted', cls: 'badge-failed' },
      skipped: { label: 'Skipped', cls: 'badge-skipped' },
      didNotRun: { label: 'Did not run', cls: 'badge-did-not-run' },
    };

    const annotationBadge = (annotation: AnnotationRecord) => {
      const cls = annotation.type === 'compare-mismatch' ? 'anno-mismatch' : annotation.type === 'compare' ? 'anno-match' : 'anno-info';
      return `<div class="annotation ${cls}"><span class="annotation-type">${this.escapeHtml(annotation.type)}</span>${this.escapeHtml(annotation.description)}</div>`;
    };

    const testRows = allTests
      .map((test) => {
        const meta = statusMeta[test.status] ?? { label: test.status, cls: 'badge-skipped' };
        const flakyBadge = test.outcome === 'flaky' ? '<span class="badge badge-flaky">Flaky</span>' : '';
        const envFlakyBadge = test.envFlaky
          ? `<span class="badge badge-envflaky" title="${this.escapeHtml(test.envFlakyReason ?? '')}">Env flakiness?</span>`
          : '';
        const retryBadge = test.retry > 0 ? `<span class="retry-pill">retry ${test.retry}</span>` : '';
        const hasDetail = test.annotations.length > 0 || !!test.errorStack;
        const fullTitle = test.describe ? `${test.describe} › ${test.title}` : test.title;

        const body = hasDetail
          ? `<div class="test-detail">
              ${test.annotations.length ? `<div class="annotation-list">${test.annotations.map(annotationBadge).join('')}</div>` : ''}
              ${
                test.envFlaky
                  ? `<div class="envflaky-note">⚠️ Possible environment flakiness: ${this.escapeHtml(test.envFlakyReason ?? '')}. This looks like a timing/network issue, not necessarily a logic bug — re-run to confirm.</div>`
                  : ''
              }
              ${
                test.errorStack
                  ? `<pre class="failed-error">${this.escapeHtml(test.errorStack.split('\n').slice(0, 12).join('\n'))}</pre>`
                  : test.errorMessage
                    ? `<pre class="failed-error">${this.escapeHtml(test.errorMessage)}</pre>`
                    : ''
              }
            </div>`
          : '';

        return `
        <details class="test-row" data-role="${this.escapeHtml(test.role)}" data-status="${test.status}" data-search="${this.escapeHtml((fullTitle + ' ' + test.role + ' ' + path.basename(test.file)).toLowerCase())}" ${hasDetail ? '' : 'data-no-detail'}>
          <summary>
            <span class="col-status"><span class="badge ${meta.cls}">${meta.label}</span>${flakyBadge}${envFlakyBadge}</span>
            <span class="col-role">${this.escapeHtml(test.role)}</span>
            <span class="col-title">${this.escapeHtml(fullTitle)}${retryBadge}</span>
            <span class="col-file">${this.escapeHtml(path.basename(test.file))}:${test.line}</span>
            <span class="col-duration">${test.duration ? this.formatDuration(test.duration) : '—'}</span>
            <span class="col-expand">${hasDetail ? '▸' : ''}</span>
          </summary>
          ${body}
        </details>`;
      })
      .join('');

    const failedList = failedTests.length
      ? failedTests
          .map((test) => {
            const fullTitle = test.describe ? `${test.describe} › ${test.title}` : test.title;
            return `
          <li class="failed-item${test.envFlaky ? ' failed-item-envflaky' : ''}">
            <div class="failed-item-head">
              <span class="failed-title">${this.escapeHtml(fullTitle)}</span>
              <span class="failed-role-tag">${this.escapeHtml(test.role)}</span>
              ${test.envFlaky ? '<span class="badge badge-envflaky">Env flakiness?</span>' : ''}
            </div>
            <div class="failed-file">${this.escapeHtml(path.basename(test.file))}:${test.line} · ${this.formatDuration(test.duration)}${test.retry ? ` · retried ${test.retry}×` : ''}</div>
            ${test.annotations.length ? `<div class="annotation-list">${test.annotations.map(annotationBadge).join('')}</div>` : ''}
            ${test.envFlaky ? `<div class="envflaky-note">⚠️ ${this.escapeHtml(test.envFlakyReason ?? '')} — likely a timing/network issue, not necessarily a logic bug. Re-run to confirm.</div>` : ''}
            ${test.errorStack ? `<pre class="failed-error">${this.escapeHtml(test.errorStack.split('\n').slice(0, 8).join('\n'))}</pre>` : test.errorMessage ? `<pre class="failed-error">${this.escapeHtml(test.errorMessage)}</pre>` : ''}
          </li>`;
          })
          .join('')
      : '';

    const comparisonMatched = comparisons.filter((c) => c.match).length;
    const comparisonRows = comparisons
      .map(
        (c) => `
        <tr class="${c.match ? '' : 'comparison-mismatch-row'}">
          <td class="col-role">${this.escapeHtml(c.role)}</td>
          <td>${this.escapeHtml(c.testTitle)}</td>
          <td>${this.escapeHtml(c.label)}</td>
          <td class="col-num">${c.dashboardValue}</td>
          <td class="col-num">${c.pageValue}</td>
          <td class="col-num">${c.dashboardValue - c.pageValue === 0 ? '—' : c.dashboardValue - c.pageValue}</td>
          <td><span class="badge ${c.match ? 'badge-passed' : 'badge-failed'}">${c.match ? 'Match' : 'Mismatch'}</span></td>
        </tr>`,
      )
      .join('');

    const loggedInList = loggedInAccounts.length
      ? loggedInAccounts
          .map(
            (a) =>
              `<div class="account-chip"><strong>${this.escapeHtml(a.role)}</strong><span>${this.escapeHtml(a.email)}</span></div>`,
          )
          .join('')
      : '';

    const envRows = this.environmentInfo()
      .map((row) => `<div class="env-row"><span class="env-label">${this.escapeHtml(row.label)}</span><span class="env-value">${this.escapeHtml(row.value)}</span></div>`)
      .join('');

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="${favicon}">
  <title>RSHUB Test Dashboard — ${envLabel}</title>
  <style>
    :root {
      color-scheme: light dark;
      font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --bg: #f3f6f8;
      --text: #17222b;
      --text-dim: #647681;
      --text-faint: #7d8c94;
      --card-bg: #fff;
      --card-border: #dbe4e8;
      --track: #edf1f3;
      --passed: #19a974;
      --failed: #e05263;
      --skipped: #a6b1c2;
      --did-not-run: #d28a3a;
      --flaky: #7c5cff;
      --passed-bg: #effaf5; --passed-border: #9bd8bf; --passed-text: #16845c;
      --failed-bg: #fff4f5; --failed-border: #edb0b8; --failed-text: #c63f51;
      --skipped-bg: #fffcf0; --skipped-border: #d5c891; --skipped-text: #8c7622;
      --dnr-bg: #fff8ee; --dnr-border: #e4bd8a; --dnr-text: #b66b20;
      --flaky-bg: #f4f0ff; --flaky-border: #c8b8ff; --flaky-text: #6644d6;
      --envflaky-bg: #fff9e8; --envflaky-border: #e8cf7a; --envflaky-text: #8a6d10;
      --total-bg: #f0f8fb; --total-border: #9bc5d4; --total-text: #16718b;
      --env-test-bg: #f0f8fb; --env-test-border: #9bc5d4; --env-test-text: #16718b;
      --env-dev-bg: #fff4e8; --env-dev-border: #f0b374; --env-dev-text: #a65a10;
      --accent: #18815d;
      --error-bg: #2a1418;
      --error-text: #ffb4bd;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0f1417;
        --text: #eef3f5;
        --text-dim: #a7b4bb;
        --text-faint: #7f8f97;
        --card-bg: #171e22;
        --card-border: #263139;
        --track: #222b30;
        --passed-bg: #0f2b21; --passed-border: #1e5a41; --passed-text: #3ddc97;
        --failed-bg: #331319; --failed-border: #6b2530; --failed-text: #ff8a97;
        --skipped-bg: #2b2a1c; --skipped-border: #574f2a; --skipped-text: #d9c674;
        --dnr-bg: #2c1f10; --dnr-border: #6b451c; --dnr-text: #eba55c;
        --flaky-bg: #1e1830; --flaky-border: #4a3a80; --flaky-text: #b6a1ff;
        --envflaky-bg: #2b2408; --envflaky-border: #6b5a1c; --envflaky-text: #e8cf7a;
        --total-bg: #0e2530; --total-border: #235267; --total-text: #6cc3e0;
        --env-test-bg: #0e2530; --env-test-border: #235267; --env-test-text: #6cc3e0;
        --env-dev-bg: #2c1c0c; --env-dev-border: #6b451c; --env-dev-text: #f0b374;
        --error-bg: #1c0e11;
        --error-text: #ff9ba5;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-width: 320px; background: var(--bg); background-image: radial-gradient(circle at 1px 1px, var(--card-border) 1px, transparent 0); background-size: 28px 28px; background-attachment: fixed; color: var(--text); transition: background .2s, color .2s; }
    main { max-width: 1180px; margin: 0 auto; padding: 48px 28px 64px; position: relative; }
    main::before { content: ""; position: absolute; top: -80px; left: -220px; width: 420px; height: 420px; border-radius: 50%; background: radial-gradient(circle, var(--passed) 0%, transparent 70%); opacity: .08; pointer-events: none; z-index: -1; }
    main::after { content: ""; position: absolute; top: 260px; right: -260px; width: 460px; height: 460px; border-radius: 50%; background: radial-gradient(circle, var(--total-text) 0%, transparent 70%); opacity: .07; pointer-events: none; z-index: -1; }
    .top-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
    .brand { display: flex; align-items: center; gap: 14px; }
    .top-badges { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .brand-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(135deg, var(--accent), var(--total-text)); color: #fff; font-weight: 800; font-size: 15px; letter-spacing: -.02em; flex: 0 0 auto; }
    .eyebrow { margin: 0 0 6px; color: var(--accent); font-size: 12px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
    h1 { margin: 0; color: var(--text); font-size: clamp(26px, 4.4vw, 42px); letter-spacing: -.03em; }
    .subtitle { margin: 10px 0 28px; color: var(--text-dim); font-size: 15px; }
    .run-meta { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 8px; }
    .run-meta span { color: var(--text-faint); font-size: 13px; }
    .status-chip { display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border-radius: 99px; font-size: 13px; font-weight: 700; border: 1px solid; white-space: nowrap; }
    .status-chip.ok { background: var(--passed-bg); border-color: var(--passed-border); color: var(--passed-text); }
    .status-chip.bad { background: var(--failed-bg); border-color: var(--failed-border); color: var(--failed-text); }
    .env-badge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 99px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; border: 1px solid; white-space: nowrap; }
    .env-badge.test { background: var(--env-test-bg); border-color: var(--env-test-border); color: var(--env-test-text); }
    .env-badge.dev { background: var(--env-dev-bg); border-color: var(--env-dev-border); color: var(--env-dev-text); }
    .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 14px; margin: 24px 0 18px; }
    .stat, .panel, .role-card { background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 10px; box-shadow: 0 8px 24px #0000000a; }
    .stat { padding: 20px; }
    .stat-total { border-color: var(--total-border); background: var(--total-bg); }
    .stat-passed { border-color: var(--passed-border); background: var(--passed-bg); }
    .stat-failed { border-color: var(--failed-border); background: var(--failed-bg); }
    .stat-skipped { border-color: var(--skipped-border); background: var(--skipped-bg); }
    .stat-did-not-run { border-color: var(--dnr-border); background: var(--dnr-bg); }
    .stat-flaky { border-color: var(--flaky-border); background: var(--flaky-bg); }
    .stat-label { color: var(--text-dim); font-size: 13px; font-weight: 700; }
    .stat-value { margin-top: 10px; font-size: 32px; font-weight: 800; line-height: 1; }
    .stat-total .stat-value { color: var(--total-text); }
    .stat-passed .stat-value { color: var(--passed-text); }
    .stat-failed .stat-value { color: var(--failed-text); }
    .stat-skipped .stat-value { color: var(--skipped-text); }
    .stat-did-not-run .stat-value { color: var(--dnr-text); }
    .stat-flaky .stat-value { color: var(--flaky-text); }
    .stat-meta { margin-top: 9px; color: var(--text-faint); font-size: 12px; }
    .dashboard { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(320px, .9fr); gap: 18px; margin-bottom: 18px; }
    .panel { padding: 26px; }
    .panel h2 { margin: 0; color: var(--text); font-size: 17px; }
    .panel-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 24px; }
    .panel-heading span { color: var(--text-faint); font-size: 12px; }
    .donut-area { display: flex; align-items: center; justify-content: center; gap: 34px; min-height: 240px; }
    .donut { display: grid; width: 180px; height: 180px; flex: 0 0 180px; place-items: center; border-radius: 50%; background: ${chartBackground}; animation: spin-in .8s ease-out; }
    .donut::after { width: 122px; height: 122px; border-radius: 50%; background: var(--card-bg); content: ""; grid-area: 1 / 1; }
    .donut-label { z-index: 1; grid-area: 1 / 1; text-align: center; }
    .donut-label strong { display: block; color: var(--text); font-size: 32px; line-height: 1; }
    .donut-label span { display: block; margin-top: 7px; color: var(--text-faint); font-size: 12px; }
    @keyframes spin-in { from { transform: rotate(-90deg) scale(.85); opacity: 0; } to { transform: rotate(0) scale(1); opacity: 1; } }
    .legend { display: grid; gap: 14px; min-width: 150px; }
    .legend-item { display: grid; grid-template-columns: 10px 1fr auto; align-items: center; gap: 9px; color: var(--text-dim); font-size: 13px; }
    .legend-item strong { color: var(--text); font-size: 15px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; }
    .passed-dot { background: var(--passed); }
    .failed-dot { background: var(--failed); }
    .skipped-dot { background: var(--skipped); }
    .did-not-run-dot { background: var(--did-not-run); }
    .bar-list { display: grid; gap: 22px; padding-top: 10px; }
    .bar-label { display: flex; justify-content: space-between; margin-bottom: 9px; color: var(--text-dim); font-size: 13px; font-weight: 700; }
    .bar-label span { color: var(--text-faint); font-weight: 500; }
    .track { height: 12px; overflow: hidden; border-radius: 99px; background: var(--track); }
    .bar { height: 100%; border-radius: inherit; animation: grow-in 1s ease-out; }
    @keyframes grow-in { from { width: 0 !important; } }
    .passed-bar { width: ${passedPercentage}%; background: var(--passed); }
    .failed-bar { width: ${failedPercentage}%; background: var(--failed); }
    .skipped-bar { width: ${skippedPercentage}%; background: var(--skipped); }
    .did-not-run-bar { width: ${didNotRunPercentage}%; background: var(--did-not-run); }
    .section-title { margin: 36px 0 14px; font-size: 15px; font-weight: 800; color: var(--text); letter-spacing: -.01em; display: flex; align-items: baseline; gap: 10px; }
    .section-title span.hint { font-weight: 500; font-size: 12px; color: var(--text-faint); }
    .role-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
    .role-card { padding: 18px 20px; border-left-width: 4px; }
    .role-card.role-failed { border-left-color: var(--failed); }
    .role-card.role-passed { border-left-color: var(--passed); }
    .role-card.role-empty { border-left-color: var(--text-faint); }
    .role-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .role-heading h3 { margin: 0; font-size: 15px; color: var(--text); }
    .role-pill { font-size: 11px; color: var(--text-faint); background: var(--track); padding: 3px 9px; border-radius: 99px; }
    .role-track { display: flex; height: 8px; border-radius: 99px; overflow: hidden; background: var(--track); margin-bottom: 12px; }
    .role-seg-passed { background: var(--passed); }
    .role-seg-failed { background: var(--failed); }
    .role-seg-skipped { background: var(--skipped); }
    .role-seg-dnr { background: var(--did-not-run); }
    .role-stats { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; color: var(--text-faint); }
    .role-stats strong { color: var(--text); }

    .env-panel { padding: 20px 26px; }
    .env-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px 22px; }
    .env-row { display: flex; flex-direction: column; gap: 3px; }
    .env-label { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--text-faint); font-weight: 700; }
    .env-value { font-size: 13px; color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-word; }

    .account-row { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
    .account-chip { display: flex; flex-direction: column; gap: 2px; padding: 8px 14px; border-radius: 8px; background: var(--track); border: 1px solid var(--card-border); font-size: 12px; }
    .account-chip strong { color: var(--text); font-size: 12px; }
    .account-chip span { color: var(--text-faint); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

    .comparison-summary { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; font-size: 13px; color: var(--text-dim); }
    .comparison-summary strong { color: var(--text); }
    .comparison-table-wrap { overflow-x: auto; }
    .comparison-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .comparison-table th { text-align: left; padding: 10px 14px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--text-faint); border-bottom: 1px solid var(--card-border); white-space: nowrap; }
    .comparison-table td { padding: 10px 14px; border-bottom: 1px solid var(--card-border); color: var(--text); }
    .comparison-table tbody tr:last-child td { border-bottom: none; }
    .comparison-table tbody tr:hover { background: var(--track); }
    .comparison-mismatch-row { background: var(--failed-bg); }
    .col-num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

    details.panel { padding: 0; overflow: hidden; }
    details.panel summary { list-style: none; cursor: pointer; padding: 20px 26px; display: flex; align-items: center; justify-content: space-between; font-weight: 700; color: var(--text); }
    details.panel summary::-webkit-details-marker { display: none; }
    details.panel summary::after { content: "▸"; color: var(--text-faint); transition: transform .15s; }
    details.panel[open] summary::after { transform: rotate(90deg); }
    details.panel summary .failed-count { color: var(--failed-text); background: var(--failed-bg); border: 1px solid var(--failed-border); padding: 3px 11px; border-radius: 99px; font-size: 12px; margin-left: 10px; }
    .failed-list { list-style: none; margin: 0; padding: 0 26px 22px; display: grid; gap: 12px; }
    .failed-item { border: 1px solid var(--card-border); border-radius: 8px; padding: 14px 16px; }
    .failed-item-head { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 6px 10px; margin-bottom: 6px; }
    .failed-title { font-weight: 700; font-size: 13.5px; color: var(--text); min-width: 0; }
    .failed-role-tag { font-size: 11px; color: var(--failed-text); background: var(--failed-bg); border: 1px solid var(--failed-border); padding: 2px 9px; border-radius: 99px; white-space: nowrap; }
    .failed-file { font-size: 12px; color: var(--text-faint); margin-bottom: 8px; }
    .failed-error { margin: 8px 0 0; background: var(--error-bg); color: var(--error-text); padding: 10px 12px; border-radius: 6px; font-size: 11.5px; overflow-x: auto; white-space: pre-wrap; }

    .annotation-list { display: grid; gap: 6px; margin: 8px 0; }
    .annotation { font-size: 12px; padding: 7px 10px; border-radius: 6px; background: var(--track); color: var(--text-dim); display: flex; gap: 8px; align-items: baseline; }
    .annotation-type { font-size: 9px; text-transform: uppercase; letter-spacing: .05em; font-weight: 800; color: var(--text-faint); flex: 0 0 auto; }
    .annotation.anno-mismatch { background: var(--failed-bg); color: var(--failed-text); border: 1px solid var(--failed-border); }
    .annotation.anno-match { background: var(--passed-bg); color: var(--passed-text); border: 1px solid var(--passed-border); }
    .annotation.anno-info { background: var(--total-bg); color: var(--total-text); border: 1px solid var(--total-border); }

    .table-panel { padding: 0; overflow: hidden; }
    .table-controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 18px 26px; border-bottom: 1px solid var(--card-border); }
    .table-search { flex: 1 1 220px; padding: 9px 13px; border-radius: 8px; border: 1px solid var(--card-border); background: var(--bg); color: var(--text); font-size: 13px; }
    .table-search:focus { outline: 2px solid var(--total-border); outline-offset: -1px; }
    .filter-btn { padding: 7px 13px; border-radius: 99px; border: 1px solid var(--card-border); background: var(--card-bg); color: var(--text-dim); font-size: 12px; font-weight: 700; cursor: pointer; }
    .filter-btn:hover { background: var(--track); }
    .filter-btn.active { background: var(--total-bg); border-color: var(--total-border); color: var(--total-text); }
    .test-list { display: flex; flex-direction: column; }
    .test-row { border-bottom: 1px solid var(--card-border); }
    .test-row:last-child { border-bottom: none; }
    .test-row[data-no-detail] summary { cursor: default; }
    .test-row[data-no-detail] summary::after { content: ""; }
    .test-row summary { list-style: none; display: grid; grid-template-columns: 156px 120px 1fr 190px 90px 20px; align-items: start; gap: 10px; padding: 12px 26px; cursor: pointer; }
    .test-row summary::-webkit-details-marker { display: none; }
    .test-row summary::after { content: "▸"; color: var(--text-faint); font-size: 12px; transition: transform .15s; justify-self: end; }
    .test-row[open] summary::after { transform: rotate(90deg); }
    .test-row summary:hover { background: var(--track); }
    .test-row .col-status { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; padding-top: 1px; }
    .test-row .col-role, .test-row .col-title, .test-row .col-file, .test-row .col-duration, .test-row .col-expand { padding-top: 4px; }
    .test-row .col-role { color: var(--text-dim); font-size: 12.5px; white-space: nowrap; }
    .test-row .col-title { color: var(--text); font-size: 13px; display: flex; align-items: center; gap: 8px; min-width: 0; }
    .test-row .col-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .test-row .col-file { color: var(--text-faint); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; white-space: nowrap; }
    .test-row .col-duration { color: var(--text-faint); font-size: 12px; text-align: right; white-space: nowrap; }
    .test-row.hidden-row { display: none; }
    .test-detail { padding: 4px 26px 18px 26px; }
    .retry-pill { font-size: 10px; color: var(--dnr-text); background: var(--dnr-bg); border: 1px solid var(--dnr-border); padding: 1px 8px; border-radius: 99px; white-space: nowrap; }
    .badge { display: inline-block; padding: 4px 11px; border-radius: 99px; font-size: 11px; font-weight: 700; white-space: nowrap; }
    .badge-passed { background: var(--passed-bg); border: 1px solid var(--passed-border); color: var(--passed-text); }
    .badge-failed { background: var(--failed-bg); border: 1px solid var(--failed-border); color: var(--failed-text); }
    .badge-skipped { background: var(--skipped-bg); border: 1px solid var(--skipped-border); color: var(--skipped-text); }
    .badge-did-not-run { background: var(--dnr-bg); border: 1px solid var(--dnr-border); color: var(--dnr-text); }
    .badge-flaky { background: var(--flaky-bg); border: 1px solid var(--flaky-border); color: var(--flaky-text); margin-left: 4px; }
    .badge-envflaky { background: var(--envflaky-bg); border: 1px solid var(--envflaky-border); color: var(--envflaky-text); margin-left: 4px; }
    .envflaky-note { background: var(--envflaky-bg); border: 1px solid var(--envflaky-border); color: var(--envflaky-text); border-radius: 8px; padding: 8px 12px; font-size: 12.5px; line-height: 1.5; margin: 8px 0; }
    .failed-count-split { font-size: 11px; font-weight: 600; color: var(--envflaky-text); background: var(--envflaky-bg); border: 1px solid var(--envflaky-border); border-radius: 99px; padding: 2px 10px; margin-left: 10px; }
    .failed-item-envflaky { border-left: 3px solid var(--envflaky-border); }

    footer { margin-top: 46px; padding-top: 20px; border-top: 1px solid var(--card-border); color: var(--text-faint); font-size: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }

    @media (max-width: 900px) { .stats { grid-template-columns: repeat(3, 1fr); } .test-row summary { grid-template-columns: 100px 90px 1fr 60px 20px; } .test-row .col-file { display: none; } }
    @media (max-width: 760px) { main { padding: 32px 18px 44px; } .stats { grid-template-columns: repeat(2, 1fr); } .dashboard { grid-template-columns: 1fr; } .test-row summary { grid-template-columns: 1fr 20px; grid-template-areas: "status expand" "role role" "title title" "duration duration"; row-gap: 4px; } }
    @media (max-width: 460px) { .donut-area { flex-direction: column; gap: 24px; } .legend { width: 100%; } }
  </style>
</head>
<body>
  <main>
    <div class="top-row">
      <div class="brand">
        <div class="brand-mark">RS</div>
        <div>
          <p class="eyebrow">RSHUB / Quality Engineering</p>
          <h1>Automated test report</h1>
        </div>
      </div>
      <div class="top-badges">
        <span class="status-chip ${overallPassed ? 'ok' : 'bad'}">${overallPassed ? '✓ All tests passed' : `${counts.failed} test${counts.failed === 1 ? '' : 's'} failed`}</span>
        <span class="env-badge ${envClass}" title="${this.escapeHtml(environment.baseURL)}">🌐 ${envLabel}</span>
      </div>
    </div>
    <p class="subtitle">End-to-end results for the latest Playwright run across every role (Engineer, Distributor, Contractor, Operator, Supporter, Salesperson).</p>
    <div class="run-meta">
      <span>⏱ ${this.formatDuration(totalDurationMs)} total run time</span>
      <span>▶ started ${this.formatDateTime(startedAt)}</span>
      <span>■ finished ${this.formatDateTime(finishedAt)}</span>
      <span>🌐 ${this.escapeHtml(environment.baseURL)}</span>
    </div>

    <section class="stats" aria-label="Test totals">
      <article class="stat stat-total"><div class="stat-label">Total tests</div><div class="stat-value">${total}</div><div class="stat-meta">Executed in this run</div></article>
      <article class="stat stat-passed"><div class="stat-label">Passed</div><div class="stat-value">${counts.passed}</div><div class="stat-meta">${passedPercentage}% of all tests</div></article>
      <article class="stat stat-failed"><div class="stat-label">Failed</div><div class="stat-value">${counts.failed}</div><div class="stat-meta">${failedPercentage}% of all tests</div></article>
      <article class="stat stat-skipped"><div class="stat-label">Skipped</div><div class="stat-value">${counts.skipped}</div><div class="stat-meta">${skippedPercentage}% of all tests</div></article>
      <article class="stat stat-did-not-run"><div class="stat-label">Did not run</div><div class="stat-value">${counts.didNotRun}</div><div class="stat-meta">${didNotRunPercentage}% of all tests</div></article>
    </section>
    ${
      counts.flaky
        ? `<section class="stats" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); margin-top: -4px;">
      <article class="stat stat-flaky"><div class="stat-label">Flaky</div><div class="stat-value">${counts.flaky}</div><div class="stat-meta">Passed only after a retry</div></article>
    </section>`
        : ''
    }

    <section class="dashboard">
      <article class="panel">
        <div class="panel-heading"><h2>Status overview</h2><span>${total} total</span></div>
        <div class="donut-area" role="img" aria-label="${counts.passed} passed, ${counts.failed} failed, ${counts.skipped} skipped, ${counts.didNotRun} did not run">
          <div class="donut"><div class="donut-label"><strong>${passedPercentage}%</strong><span>passed</span></div></div>
          <div class="legend">
            <div class="legend-item"><span class="dot passed-dot"></span><span>Passed</span><strong>${counts.passed}</strong></div>
            <div class="legend-item"><span class="dot failed-dot"></span><span>Failed</span><strong>${counts.failed}</strong></div>
            <div class="legend-item"><span class="dot skipped-dot"></span><span>Skipped</span><strong>${counts.skipped}</strong></div>
            <div class="legend-item"><span class="dot did-not-run-dot"></span><span>Did not run</span><strong>${counts.didNotRun}</strong></div>
          </div>
        </div>
      </article>
      <article class="panel">
        <div class="panel-heading"><h2>Test results</h2><span>By count</span></div>
        <div class="bar-list">
          <div><div class="bar-label">Passed <span>${counts.passed} tests</span></div><div class="track"><div class="bar passed-bar"></div></div></div>
          <div><div class="bar-label">Failed <span>${counts.failed} tests</span></div><div class="track"><div class="bar failed-bar"></div></div></div>
          <div><div class="bar-label">Skipped <span>${counts.skipped} tests</span></div><div class="track"><div class="bar skipped-bar"></div></div></div>
          <div><div class="bar-label">Did not run <span>${counts.didNotRun} tests</span></div><div class="track"><div class="bar did-not-run-bar"></div></div></div>
        </div>
      </article>
    </section>

    <p class="section-title">Run environment</p>
    <article class="panel env-panel">
      <div class="env-grid">
        ${envRows}
      </div>
    </article>

    <p class="section-title">By role</p>
    <section class="role-grid">
      ${roleCards}
    </section>

    ${
      comparisons.length
        ? `
    <p class="section-title">Dashboard ↔ page number comparisons <span class="hint">every dashboard-vs-specific-page value asserted this run</span></p>
    <article class="panel">
      ${loggedInList ? `<div class="account-row">${loggedInList}</div>` : ''}
      <div class="comparison-summary">
        <span class="badge ${comparisonMatched === comparisons.length ? 'badge-passed' : 'badge-failed'}">${comparisonMatched}/${comparisons.length} matched</span>
        <span>Values are read live from each role's dashboard, then compared to the equivalent specific page.</span>
      </div>
      <div class="comparison-table-wrap">
        <table class="comparison-table">
          <thead>
            <tr>
              <th>Role</th>
              <th>Test</th>
              <th>Metric</th>
              <th class="col-num">Dashboard</th>
              <th class="col-num">Page</th>
              <th class="col-num">Diff</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            ${comparisonRows}
          </tbody>
        </table>
      </div>
    </article>`
        : ''
    }

    ${
      failedTests.length
        ? `
    <details class="panel" style="margin-top: 18px;" open>
      <summary>Failed tests <span class="failed-count">${failedTests.length}</span>${
            failedTests.filter((t) => t.envFlaky).length
              ? `<span class="failed-count-split">${failedTests.filter((t) => t.envFlaky).length} possible environment flakiness · ${failedTests.filter((t) => !t.envFlaky).length} other</span>`
              : ''
          }</summary>
      <ul class="failed-list">
        ${failedList}
      </ul>
    </details>`
        : ''
    }

    <p class="section-title">Full test log <span class="hint">click a row for annotations & error details</span></p>
    <article class="panel table-panel">
      <div class="table-controls">
        <input class="table-search" id="test-search" type="search" placeholder="Search by test, role or file…">
        <button class="filter-btn active" data-filter="all">All (${total})</button>
        <button class="filter-btn" data-filter="passed">Passed (${counts.passed})</button>
        <button class="filter-btn" data-filter="failed">Failed (${counts.failed})</button>
        <button class="filter-btn" data-filter="skipped">Skipped (${counts.skipped})</button>
        <button class="filter-btn" data-filter="didNotRun">Did not run (${counts.didNotRun})</button>
      </div>
      <div class="test-list" id="test-list">
        ${testRows}
      </div>
    </article>

    <footer>
      <span>Generated by RSHUB's Playwright summary reporter</span>
      <span>${this.formatDateTime(finishedAt)}</span>
    </footer>
  </main>
  <script>
    (function () {
      var search = document.getElementById('test-search');
      var list = document.getElementById('test-list');
      var filterButtons = Array.prototype.slice.call(document.querySelectorAll('.filter-btn'));
      var rows = Array.prototype.slice.call(list.querySelectorAll('.test-row'));
      var activeFilter = 'all';

      function applyFilters() {
        var query = (search.value || '').trim().toLowerCase();
        rows.forEach(function (row) {
          var matchesFilter = activeFilter === 'all' || row.getAttribute('data-status') === activeFilter;
          var matchesSearch = !query || (row.getAttribute('data-search') || '').indexOf(query) !== -1;
          row.classList.toggle('hidden-row', !(matchesFilter && matchesSearch));
        });
      }

      search.addEventListener('input', applyFilters);
      filterButtons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          filterButtons.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          activeFilter = btn.getAttribute('data-filter');
          applyFilters();
        });
      });
    })();
  </script>
</body>
</html>`;
  }
}
