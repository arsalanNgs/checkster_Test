import * as dotenv from 'dotenv';
import * as path from 'path';

// Load .env from project root
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

/**
 * Typed environment configuration.
 * All env variables are validated at load time — tests will fail fast
 * if a required variable is missing, not midway through a test run.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `[envConfig] Missing required environment variable: "${name}". ` +
        `Please check your .env file against .env.example.`
    );
  }
  return value;
}

function optionalEnv(name: string, defaultValue: string): string {
  return process.env[name] ?? defaultValue;
}

/**
 * Browsers the test suite can target.
 *  - 'chromium' | 'firefox' | 'webkit' — run a single browser project
 *  - 'all' — run every supported browser (legacy multi-browser mode)
 *
 * Default is 'chromium' so a plain `npm test` runs on a single browser.
 * Switch by setting BROWSER in .env or on the CLI:
 *   BROWSER=firefox npm test
 *   BROWSER=all npm test
 */
export type BrowserSetting = 'chromium' | 'firefox' | 'webkit' | 'all';

const SUPPORTED_BROWSERS: readonly BrowserSetting[] = [
  'chromium',
  'firefox',
  'webkit',
  'all',
] as const;

function validateBrowser(value: string): BrowserSetting {
  const normalized = value.trim().toLowerCase() as BrowserSetting;
  if (!SUPPORTED_BROWSERS.includes(normalized)) {
    throw new Error(
      `[envConfig] Invalid BROWSER="${value}". ` +
        `Supported values: ${SUPPORTED_BROWSERS.join(', ')}.`
    );
  }
  return normalized;
}

export const envConfig = {
  /** Base URL of the application under test */
  baseUrl: requireEnv('BASE_URL'),

  /** Login credentials */
  credentials: {
    email: requireEnv('USER_EMAIL'),
    password: requireEnv('USER_PASSWORD'),
  },

  /**
   * Which browser project(s) to register in playwright.config.ts.
   * Defaults to 'chromium' — change via the BROWSER env var.
   */
  browser: validateBrowser(optionalEnv('BROWSER', 'chromium')),

  /** Browser settings */
  headless: optionalEnv('HEADLESS', 'true') !== 'false',

  /** Timeouts in milliseconds */
  defaultTimeout: parseInt(optionalEnv('DEFAULT_TIMEOUT', '30000'), 10),
  navigationTimeout: parseInt(optionalEnv('NAVIGATION_TIMEOUT', '60000'), 10),
} as const;

export type EnvConfig = typeof envConfig;
