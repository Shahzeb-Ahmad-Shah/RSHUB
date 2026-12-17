/**
 * Environment URLs are safe to keep in source. Login credentials are read
 * from environment variables so they are not committed with the test suite.
 *
 * Switch environments with ONE argument, no other file needs touching:
 *
 *   npx playwright test                 # test (default)
 *   TEST_ENV=dev npx playwright test    # dev
 *
 * playwright.config.ts reads `currentEnv.baseURL` for `use.baseURL`, and
 * every role's auth.setup.ts reads `currentEnv.users.<role>` +
 * `currentEnv.password`. Set TEST_* or DEV_* credentials for the selected
 * environment; GitHub Actions reads the TEST_* values from repository secrets.
 *
 * All page objects must navigate with relative paths (e.g. `page.goto('/')`
 * or the default no-arg `page.goto(this.URL)`), never a hardcoded absolute
 * "https://testrshub..." URL — Playwright resolves a relative goto()
 * against `use.baseURL`, which is exactly what makes switching TEST_ENV
 * actually take effect everywhere instead of only in whichever spot still
 * has the real domain typed out.
 */

export type EnvName = 'test' | 'dev';

export type Role =
  | 'engineer'
  | 'distributor'
  | 'contractor'
  | 'operator'
  | 'supporter'
  | 'salesperson';

export interface EnvConfig {
  baseURL: string;
  password: string;
  users: Record<Role, string>;
}

const ENVIRONMENTS: Record<EnvName, { baseURL: string; variablePrefix: string }> = {
  test: {
    baseURL: 'https://testrshub.forcetechnology.com/',
    variablePrefix: 'TEST',
  },
  dev: {
    baseURL: 'https://devrshub.forcetechnology.com/',
    variablePrefix: 'DEV',
  },
};

declare const process: {
  env: Record<string, string | undefined>;
};

function isEnvName(value: string): value is EnvName {
  return value === 'test' || value === 'dev';
}

function requiredVariable(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

const requestedEnv = (process.env.TEST_ENV ?? 'test').trim().toLowerCase();

if (!isEnvName(requestedEnv)) {
  const valid = Object.keys(ENVIRONMENTS).join(', ');
  throw new Error(
    `Unknown TEST_ENV "${process.env.TEST_ENV}". Valid values: ${valid}.`
  );
}

const selectedEnv = ENVIRONMENTS[requestedEnv];
const variablePrefix = selectedEnv.variablePrefix;

export const currentEnvName = requestedEnv;
export const currentEnv: EnvConfig = {
  baseURL: selectedEnv.baseURL,
  password: requiredVariable(`${variablePrefix}_PASSWORD`),
  users: {
    engineer: requiredVariable(`${variablePrefix}_ENGINEER_EMAIL`),
    distributor: requiredVariable(`${variablePrefix}_DISTRIBUTOR_EMAIL`),
    contractor: requiredVariable(`${variablePrefix}_CONTRACTOR_EMAIL`),
    operator: requiredVariable(`${variablePrefix}_OPERATOR_EMAIL`),
    supporter: requiredVariable(`${variablePrefix}_SUPPORTER_EMAIL`),
    salesperson: requiredVariable(`${variablePrefix}_SALESPERSON_EMAIL`),
  },
};
