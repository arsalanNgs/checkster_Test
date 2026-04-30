import { test as base } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { BuilderPage } from '../pages/BuilderPage';
import { TemplatesPage } from '../pages/TemplatesPage';
import { DemoPage } from '../pages/DemoPage';
import { validUser } from '../data/users';

/**
 * Extended fixture types.
 * Add new page objects here as the suite grows.
 */
export type PageFixtures = {
  loginPage: LoginPage;
  builderPage: BuilderPage;
  templatesPage: TemplatesPage;
  demoPage: DemoPage;
};

/**
 * Custom test fixtures that pre-instantiate page objects.
 *
 * Usage in tests:
 *   import { test } from '@fixtures/fixtures';
 *   test('my test', async ({ loginPage }) => { ... });
 *   test('builder test', async ({ loginPage, builderPage }) => { ... });
 */
export const test = base.extend<PageFixtures>({
  /**
   * Fixture: loginPage
   * Navigates to the login screen before each test automatically.
   */
  loginPage: async ({ page }, use) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await use(loginPage);
  },

  /**
   * Fixture: builderPage
   * Creates a BuilderPage instance for template builder tests.
   * Note: Does not navigate automatically - tests should call goto() as needed.
   */
  builderPage: async ({ page }, use) => {
    const builderPage = new BuilderPage(page);
    await use(builderPage);
  },

  /**
   * Fixture: templatesPage
   * Logs in (via the loginPage fixture's auto-navigation) and yields a
   * TemplatesPage instance. Tests call gotoEdit(id) to open a specific template.
   */
  templatesPage: async ({ page, loginPage }, use) => {
    // loginPage fixture brought us to /Account/Login already. Authenticate
    // so subsequent page navigations land us inside the app.
    if (!(await loginPage.isLoggedIn())) {
      await loginPage.login(validUser);
    }
    const templatesPage = new TemplatesPage(page);
    await templatesPage.ensureWideViewport();
    await use(templatesPage);
  },

  /**
   * Fixture: demoPage
   * Page Object for the runtime preview at `/Templates/Demo/{id}`. Does not
   * navigate — tests reach the demo via `templatesPage.clickQrCode()` and
   * then call `demoPage.waitForReady()` before interacting.
   */
  demoPage: async ({ page }, use) => {
    const demoPage = new DemoPage(page);
    await use(demoPage);
  },
});

export { expect } from '@playwright/test';
