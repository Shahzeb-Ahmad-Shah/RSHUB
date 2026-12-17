# RSHUB Playwright Test Suite

Automated end-to-end tests for RSHUB, organized by user role and built with Playwright and the TypeScript Page Object Model pattern.

## Prerequisites

- Node.js LTS
- npm
- Chrome-compatible Playwright browser
- Network access to the selected RSHUB environment

## Installation

```bash
npm ci
npx playwright install --with-deps
```

## Environments

Environment URLs are configured in
[`tests/config/environments.ts`](tests/config/environments.ts). Credentials
are read from environment variables and must not be committed.

| Environment | `TEST_ENV` | Default URL |
| --- | --- | --- |
| Test | `test` (default) | `https://testrshub.forcetechnology.com/` |
| Development | `dev` | `https://devrshub.forcetechnology.com/` |

Run the complete suite against the test environment:

```bash
npx playwright test
```

Set these variables before running locally. The six account email variables
and password must be supplied for the selected environment:

| Environment | Variables |
| --- | --- |
| Test (default) | `TEST_PASSWORD`, `TEST_ENGINEER_EMAIL`, `TEST_DISTRIBUTOR_EMAIL`, `TEST_CONTRACTOR_EMAIL`, `TEST_OPERATOR_EMAIL`, `TEST_SUPPORTER_EMAIL`, `TEST_SALESPERSON_EMAIL` |
| Development | `DEV_PASSWORD`, `DEV_ENGINEER_EMAIL`, `DEV_DISTRIBUTOR_EMAIL`, `DEV_CONTRACTOR_EMAIL`, `DEV_OPERATOR_EMAIL`, `DEV_SUPPORTER_EMAIL`, `DEV_SALESPERSON_EMAIL` |

In PowerShell, set them for the current terminal session with
`$env:TEST_PASSWORD = "..."` (and similarly for each account variable).
Avoid putting actual credentials into scripts or checked-in files.

Run the complete suite against the development environment:

macOS/Linux:

```bash
TEST_ENV=dev npx playwright test
```

Windows PowerShell:

```powershell
$env:TEST_ENV = "dev"
npx playwright test
Remove-Item Env:TEST_ENV
```

`BASE_URL` can override the environment URL for a one-off run:

macOS/Linux:

```bash
BASE_URL=https://example.test npx playwright test
```

Windows PowerShell:

```powershell
$env:BASE_URL = "https://example.test"
npx playwright test
Remove-Item Env:BASE_URL
```

To add an environment, add an entry to the `ENVIRONMENTS` map in
[`tests/config/environments.ts`](tests/config/environments.ts).

## Running Tests

Run all role projects:

```bash
npx playwright test
```

Run one role or spec:

```bash
npx playwright test --project=engineer-chromium
npx playwright test tests/01-Engineer/03-instruments.spec.ts
npx playwright test tests/01-Engineer/03-instruments.spec.ts --project=engineer-chromium
```

Run one test by title:

```bash
npx playwright test --grep "Instrument CRUD Operations"
```

Open Playwright's interactive UI:

```bash
npx playwright test --ui
```

Use headed Chromium for debugging:

```bash
npx playwright test --headed
```

List discovered tests without running them:

```bash
npx playwright test --list
```

## Projects and Authentication

The suite uses one Chrome worker and runs role projects sequentially. Authentication setup projects log in and store browser storage state under `playwright/.auth/`:

| Setup project | Storage state | Role |
| --- | --- | --- |
| `engineer-setup` | `playwright/.auth/user.json` | Engineer |
| `distributor-setup` | `playwright/.auth/distributor.json` | Distributor |
| `contractor-setup` | `playwright/.auth/contractor.json` | Contractor |
| `operator-setup` | `playwright/.auth/operator.json` | Operator |
| `supporter-setup` | `playwright/.auth/supporter.json` | Supporter |
| `salesperson-setup` | `playwright/.auth/salesperson.json` | Salesperson |

The setup chain is ordered so each role authenticates after its preceding setup project:

```text
Engineer -> Distributor -> Contractor -> Operator -> Supporter -> Salesperson
```

The `playwright/.auth/` directory is ignored by Git and is recreated by setup tests.

## Test Structure

```text
RSHUB/
├── .github/
│   └── workflows/
│       └── playwright.yml       # GitHub Actions CI workflow
├── playwright/
│   └── .auth/                   # Generated role authentication state (ignored)
├── playwright-report/           # Standard Playwright and custom HTML reports (ignored)
│   ├── index.html               # Standard Playwright HTML report
│   └── summary.html             # Custom RSHUB test dashboard
├── test-results/                # Failure artifacts and traces (ignored)
├── reporters/
│   └── summaryReporter.ts       # Custom dashboard and flakiness reporter
├── tests/
│   ├── 01-Engineer/
│   │   ├── 01-auth.setup.ts
│   │   └── *.spec.ts
│   ├── 02-Distributor/
│   │   ├── 02-auth.setup.ts
│   │   └── *.spec.ts
│   ├── 03-Contractor/
│   │   ├── 01-auth.setup.ts
│   │   └── *.spec.ts
│   ├── 04-Operator/
│   │   ├── 01-auth.setup.ts
│   │   └── *.spec.ts
│   ├── 05-Supporter/
│   │   ├── 01-auth.setup.ts
│   │   └── *.spec.ts
│   ├── 06-Salesperson/
│   │   ├── 01-auth.setup.ts
│   │   └── *.spec.ts
│   ├── config/
│   │   └── environments.ts      # Environment URLs and role accounts
│   ├── fixtures/
│   │   ├── report-template.docx
│   │   └── roleTest.ts
│   └── pages/                   # Page Object classes and retry helpers
├── .gitignore
├── package.json
├── package-lock.json
├── playwright.config.ts         # Projects, reporters, timeouts, and retries
├── README.md
└── tsconfig.json
```

## Page Object Model

Page classes live in [`tests/pages/`](tests/pages/) and encapsulate navigation, locators, and actions for a feature.

- Page objects accept a Playwright `Page` in the constructor.
- Keep feature-specific selectors and waits in page objects.
- Keep assertions in specs, unless an assertion is reused across flows.
- Use [`tests/pages/retry.ts`](tests/pages/retry.ts) for a demonstrated application race or a slow UI step.
- Give each CRUD flow unique data where possible to prevent interference between repeated runs.

The retry helper also provides:

- `retryStep()` for retrying an operation that can fail due to a known UI race.
- `actionUntilVisible()` / `clickUntilVisible()` for actions whose target dialog or menu may appear slowly or after a re-render.
- `dismissDialogIfOpen()` for cleaning up a dialog left open after a server-side duplicate response.

## Reporting

Every run produces:

- Playwright's list output in the terminal.
- A standard Playwright report at `playwright-report/index.html`.
- A custom RSHUB dashboard at `playwright-report/summary.html`.
- Trace files for the first retry of a failed test.

Open the standard report:

```bash
npx playwright show-report
```

Open the custom dashboard directly:

Windows:

```powershell
Start-Process .\playwright-report\summary.html
```

macOS:

```bash
open playwright-report/summary.html
```

Linux:

```bash
xdg-open playwright-report/summary.html
```

The custom [`summaryReporter.ts`](reporters/summaryReporter.ts) also:

- Shows the active environment and base URL.
- Summarizes pass, fail, skipped, did-not-run, and flaky outcomes by role.
- Records dashboard-versus-page comparison results.
- Classifies likely environment-related timeout and network failures in the terminal and dashboard.

## Retry and Timeout Configuration

Configured in [`playwright.config.ts`](playwright.config.ts):

- Workers: `1`
- Test timeout: `60` seconds
- Expect timeout: `10` seconds
- Action timeout: `15` seconds
- Navigation timeout: `30` seconds
- Whole-test retries: `1` locally and `2` in CI
- Trace mode: captured on the first retry
- Fully parallel: disabled

Page-level retry helpers provide additional protection for known UI races; they do not replace fixing genuine application bugs.

## GitHub Actions

The workflow runs the test suite on every push to any branch and on pull
requests targeting any branch. Configure the seven `TEST_*` values above as
GitHub Actions repository secrets under **Settings → Secrets and variables →
Actions**. Without these secrets, the workflow starts but authentication
setup fails with a missing-variable error.

Typical first push from a local repository:

```bash
git add .
git commit -m "Add RSHUB Playwright tests"
git branch -M main
git remote add origin https://github.com/<OWNER>/<REPOSITORY>.git
git push -u origin main
```

For subsequent changes:

```bash
git add .
git commit -m "Describe your change"
git push
```

You can see each run in the repository's **Actions** tab. A failed workflow
will show which step or test failed; the Playwright report is uploaded as a
workflow artifact.

The workflow in [`.github/workflows/playwright.yml`](.github/workflows/playwright.yml):

- Runs on pushes to any branch and pull requests targeting any branch.
- Uses the latest Node.js LTS.
- Runs `npm ci`.
- Installs Playwright with system dependencies.
- Runs `npx playwright test`.
- Uploads `playwright-report/` as an artifact for 30 days, even after a cancelled or failed run.

The CI environment uses the default `test` environment unless the workflow or environment variables are changed.

## Troubleshooting

### Authentication fails

- Check that all credential environment variables for the selected environment are set.
- Remove stale generated state with `Remove-Item -Recurse -Force playwright/.auth` on Windows or `rm -rf playwright/.auth` on macOS/Linux.
- Run the relevant setup project first, for example:

  ```bash
  npx playwright test --project=engineer-setup
  ```

### Tests time out or lose network connectivity

- Verify the target URL is reachable.
- Confirm `TEST_ENV` and `BASE_URL` values in the current shell.
- Re-run only the failed spec or test to distinguish a transient environment failure from a repeatable application defect.
- Inspect the matching trace under `test-results/` or `playwright-report/`.

### A report is missing

Generated reports are intentionally ignored by Git. Run the suite again, or download the `playwright-report` artifact from GitHub Actions.
