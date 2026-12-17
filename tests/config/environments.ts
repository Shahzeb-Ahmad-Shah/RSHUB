/**
 * Single source of truth for "which environment am I testing against" —
 * the base URL plus every role's login email, one object per environment.
 *
 * Switch environments with ONE argument, no other file needs touching:
 *
 *   npx playwright test                 # test (default)
 *   TEST_ENV=dev npx playwright test    # dev
 *
 * playwright.config.ts reads `currentEnv.baseURL` for `use.baseURL`, and
 * every role's auth.setup.ts reads `currentEnv.users.<role>` +
 * `currentEnv.password` instead of a hardcoded email/password pair — so
 * one TEST_ENV value moves the URL and all six logins together and they
 * can never drift out of sync with each other.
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
  /** Same password for every role, in every environment (as provided). */
  password: string;
  users: Record<Role, string>;
}

const ENVIRONMENTS: Record<EnvName, EnvConfig> = {
  test: {
    baseURL: 'https://testrshub.forcetechnology.com/',
    password: 'Lyngby2024',
    users: {
      engineer: 'ft.engineer_test@teo-intl.com',
      distributor: 'ft.distributor_test@teo-intl.com',
      contractor: 'ft.contractor_test@teo-intl.com',
      operator: 'ft.operator_test@teo-intl.com',
      supporter: 'ft.supporter_test@teo-intl.com',
      salesperson: 'ft.salesperson_test@teo-intl.com',
    },
  },
  dev: {
    baseURL: 'https://devrshub.forcetechnology.com/',
    password: 'Lyngby2024',
    users: {
      engineer: 'ft.engineer@teo-intl.com',
      distributor: 'ft.distributor@teo-intl.com',
      contractor: 'ft.contractor@teo-intl.com',
      operator: 'ft.operator@teo-intl.com',
      supporter: 'ft.supporter@teo-intl.com',
      salesperson: 'ft.salesperson@teo-intl.com',
    },
  },
};

declare const process: {
  env: Record<string, string | undefined>;
};

const requestedEnv = (process.env.TEST_ENV ?? 'test').trim().toLowerCase() as EnvName;

if (!(requestedEnv in ENVIRONMENTS)) {
  const valid = Object.keys(ENVIRONMENTS).join(', ');
  throw new Error(
    `Unknown TEST_ENV "${process.env.TEST_ENV}". Valid values: ${valid}.`
  );
}

export const currentEnvName: EnvName = requestedEnv;
export const currentEnv: EnvConfig = ENVIRONMENTS[requestedEnv];
