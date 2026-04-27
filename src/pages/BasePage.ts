import { Page, expect } from '@playwright/test';

/**
 * Base Page Object — all page classes extend this.
 * Provides common navigation, waiting, and utility methods.
 */
export abstract class BasePage {
  protected readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Navigate to a specific path relative to the baseURL.
   * Waits for the page to reach 'networkidle' before resolving.
   */
  async navigate(path: string = '/'): Promise<void> {
    await this.page.goto(path, { waitUntil: 'domcontentloaded' });
  }

  /**
   * Wait until the page's network is idle (no pending requests).
   */
  async waitForPageLoad(): Promise<void> {
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Wait for a selector to be visible before proceeding.
   */
  async waitForElement(selector: string, timeout?: number): Promise<void> {
    await this.page.waitForSelector(selector, {
      state: 'visible',
      timeout: timeout ?? 30000,
    });
  }

  /**
   * Retrieve the current page URL.
   */
  async getCurrentUrl(): Promise<string> {
    return this.page.url();
  }

  /**
   * Get the text content of an element.
   */
  async getTextContent(selector: string): Promise<string | null> {
    return this.page.textContent(selector);
  }

  /**
   * Assert that the page title matches a given string or regex.
   */
  async assertTitle(titleOrRegex: string | RegExp): Promise<void> {
    await expect(this.page).toHaveTitle(titleOrRegex);
  }

  /**
   * Assert that the current URL contains a given substring.
   */
  async assertUrlContains(substring: string): Promise<void> {
    await expect(this.page).toHaveURL(new RegExp(substring));
  }

  /**
   * Take a named screenshot (saved to the test-results folder).
   */
  async takeScreenshot(name: string): Promise<Buffer> {
    return this.page.screenshot({ path: `test-results/screenshots/${name}.png`, fullPage: true });
  }

  /**
   * Pause test execution briefly for transient UI states.
   */
  async waitForTimeout(timeoutMs: number): Promise<void> {
    await this.page.waitForTimeout(timeoutMs);
  }

  /**
   * Dismiss any visible alert/modal dialogs.
   */
  async dismissAlert(): Promise<void> {
    this.page.on('dialog', (dialog) => dialog.dismiss());
  }
}
