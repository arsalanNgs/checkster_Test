import { defineConfig, devices, Project } from '@playwright/test';
import { envConfig } from './src/utils/envConfig';

/**
 * Browser projects available to the suite. The active set is filtered below
 * based on `envConfig.browser` (driven by the BROWSER env var).
 *
 * Default = 'chromium' (single browser). Set BROWSER=firefox / =webkit to
 * switch, or BROWSER=all to fan out across every browser in CI.
 */
const allBrowserProjects: Project[] = [
  {
    name: 'chromium',
    use: {
      ...devices['Desktop Chrome'],
      headless: envConfig.headless,
    },
  },
  {
    name: 'firefox',
    use: {
      ...devices['Desktop Firefox'],
      headless: envConfig.headless,
    },
  },
  {
    name: 'webkit',
    use: {
      ...devices['Desktop Safari'],
      headless: envConfig.headless,
    },
  },
];

const activeProjects: Project[] =
  envConfig.browser === 'all'
    ? allBrowserProjects
    : allBrowserProjects.filter((p) => p.name === envConfig.browser);

/**
 * Playwright Configuration
 * Docs: https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 2 : 1,
  timeout: envConfig.defaultTimeout,

  /* Reporter configuration - Allure + HTML dual reporting */
  reporter: [
  ['list'],
  ['html', { outputFolder: 'playwright-report', open: 'never' }],

  // ✅ ADD THIS (for Azure Test Run publishing)
  ['junit', { outputFile: 'test-results/junit.xml' }],

  [
    'allure-playwright',
    {
      detail: true,
      outputFolder: 'allure-results',
      suiteTitle: false,
      environmentInfo: {
        Environment: 'UAT',
        BaseURL: envConfig.baseUrl,
        Browser: envConfig.browser,
        Framework: 'Playwright',
        Language: 'TypeScript',
      },
    },
  ],
],
  use: {
    /* Base URL for all tests */
    baseURL: envConfig.baseUrl,

    /* Tracing and artifacts on failure */
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',

    /* Global timeouts */
    actionTimeout: 15000,
    navigationTimeout: envConfig.navigationTimeout,

    /* Browser context options */
    ignoreHTTPSErrors: true,

    /* Viewport */
    viewport: { width: 1280, height: 720 },
  },

  /* Active browser project(s) — controlled by the BROWSER env var */
  projects: activeProjects,

  /* Output folder for test artifacts */
  outputDir: 'test-results/',
});
