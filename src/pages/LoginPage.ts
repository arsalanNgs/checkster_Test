import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { UserCredentials } from '../data/users';

/**
 * LoginPage — Page Object Model for the Checkster login screen.
 *
 * Selectors are based on live DOM inspection of https://uat.checkster.app/
 * The app uses MudBlazor component library (Blazor/WASM).
 *
 * Confirmed selectors:
 *   - Email:    input.mud-input-slot[type="text"]  (MudBlazor text input)
 *   - Password: input.mud-input-slot[type="password"]
 *   - Button:   button.mud-button-filled-primary (text: "Log in")
 *   - Error:    .mud-alert-message  (text: "Error: Invalid login attempt.")
 *   - Post-login URL: /dashboard/home
 *   - Logged-in indicator: div.mud-avatar
 */
export class LoginPage extends BasePage {
  // ─── Locators ────────────────────────────────────────────────────────────────

  /** Email input field — MudBlazor text input slot */
  readonly emailInput: Locator;

  /** Password input field — MudBlazor password input slot */
  readonly passwordInput: Locator;

  /** Primary login submit button */
  readonly loginButton: Locator;

  /** Error alert container shown on invalid credentials */
  readonly errorAlert: Locator;

  /** Error message text inside the alert */
  readonly errorAlertMessage: Locator;

  /** User avatar visible in nav after successful login */
  readonly userAvatar: Locator;

  /** Dashboard heading visible after successful login */
  readonly dashboardHeading: Locator;

  // ─── Constructor ─────────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    // Email: MudBlazor input — first .mud-input-slot on the page (email field)
    // IDs are dynamic so we use class+positional selector or getByLabel fallback
    this.emailInput = page.locator('input.mud-input-slot').first();

    // Password: type="password" is unambiguous
    this.passwordInput = page.locator('input[type="password"]').first();

    // Login button — confirmed class: button.checkster-theme (unique to primary CTA)
    // Fallback: button text "Log in" via role
    this.loginButton = page.locator('button.checkster-theme');

    // Error alert — MudBlazor renders .mud-alert with nested .mud-alert-message
    this.errorAlert = page.locator('.mud-alert');
    this.errorAlertMessage = page.locator('.mud-alert-message');

    // Post-login indicators
    this.userAvatar = page.locator('.mud-avatar').first();
    this.dashboardHeading = page.locator('h3').filter({ hasText: 'Default Dashboard' });
  }

  // ─── Navigation ──────────────────────────────────────────────────────────────

  /**
   * Navigate directly to the login page.
   * Confirmed URL: https://uat.checkster.app/Account/Login
   */
  async goto(): Promise<void> {
    await this.navigate('/Account/Login');
    await this.waitForPageLoad();
    // Ensure login form is rendered (Blazor WASM can be slow to hydrate)
    await this.emailInput.waitFor({ state: 'visible', timeout: 20000 });
  }

  // ─── Actions ─────────────────────────────────────────────────────────────────

  /**
   * Fill the email field.
   */
  async fillEmail(email: string): Promise<void> {
    await this.emailInput.clear();
    await this.emailInput.fill(email);
  }

  /**
   * Fill the password field.
   */
  async fillPassword(password: string): Promise<void> {
    await this.passwordInput.clear();
    await this.passwordInput.fill(password);
  }

  /**
   * Click the Log In button and wait for navigation to settle.
   */
  async clickLoginButton(): Promise<void> {
    await this.loginButton.click();
    // Give Blazor WASM time to process the response
    await this.page.waitForLoadState('networkidle', { timeout: 30000 });
  }

  /**
   * Perform a full login in one call.
   * @param credentials - { email, password }
   */
  async login(credentials: UserCredentials): Promise<void> {
    await this.fillEmail(credentials.email);
    await this.fillPassword(credentials.password);
    await this.clickLoginButton();
  }

  /**
   * Perform a login and verify that the user lands on the dashboard.
   * Throws if login fails.
   */
  async loginAndVerify(credentials: UserCredentials): Promise<void> {
    await this.login(credentials);
    await this.assertUrlContains('/dashboard/home');
    await expect(this.userAvatar).toBeVisible({ timeout: 15000 });
  }

  // ─── Assertions / Queries ────────────────────────────────────────────────────

  /**
   * Returns true when the user has been redirected to /dashboard/home.
   * (i.e. login was successful)
   */
  async isLoggedIn(): Promise<boolean> {
    try {
      const url = await this.getCurrentUrl();
      return url.includes('/dashboard/home');
    } catch {
      return false;
    }
  }

  /**
   * Returns the text of the displayed error alert, or null if no alert visible.
   */
  async getErrorMessage(): Promise<string | null> {
    const isVisible = await this.errorAlertMessage.isVisible().catch(() => false);
    if (!isVisible) return null;
    return this.errorAlertMessage.textContent();
  }

  /**
   * Asserts an error alert is shown (for negative-path tests).
   */
  async assertErrorVisible(): Promise<void> {
    await expect(this.errorAlert).toBeVisible({ timeout: 10000 });
  }

  /**
   * Asserts the user is on the login page (not logged in).
   */
  async assertOnLoginPage(): Promise<void> {
    await expect(this.loginButton).toBeVisible({ timeout: 10000 });
  }

  /**
   * Asserts the user has successfully reached the dashboard.
   * Post-login URL: https://uat.checkster.app/dashboard/home
   */
  async assertLoggedIn(): Promise<void> {
    await expect(this.page).toHaveURL(/\/dashboard\/home/, { timeout: 20000 });
    await expect(this.userAvatar).toBeVisible({ timeout: 15000 });
  }
}
