import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './BasePage';

/**
 * Page Object for the Templates Demo runtime preview (`/Templates/Demo/{id}`).
 *
 * The Demo page is the consumer-facing form that Checkster renders from a
 * published template. The Templates editor links to it from the QR code in
 * the Testing panel, so daily-life specs author a template, then walk
 * through the demo to verify the full author → publish → consume loop.
 *
 * DOM contract (confirmed by `_scout-demo.spec.ts` against UAT):
 *   - Heading:          `<h3>{templateName}</h3>` (dynamic - shows the template name)
 *   - Form root:        `<form method="post">`
 *   - Question card:    `<div class="mud-paper mud-paper-outlined pa-2 mb-3">`
 *                        Each card contains a numbered prompt
 *                        `<p class="mud-typography mud-typography-body1 mb-2">
 *                           <span><b>N. </b></span>{questionText}
 *                         </p>`
 *                        and the response control(s) below.
 *
 * Per-widget controls:
 *   - Question / Text     → `input[placeholder="Start typing..."]`
 *   - Question / Number   → `input[placeholder="Enter a number..."]`
 *                            (role="spinbutton", inputmode="numeric")
 *   - Question / Date     → `input[placeholder="Select a date..."]` (readonly)
 *                            + adornment button[aria-label="Open"] opens
 *                              the MudPicker popover for day selection.
 *   - YesNo               → `div[role="radiogroup"]` with two
 *                            `label.mud-radio` rows whose accessible name
 *                            comes from the trailing
 *                            `<span class="mud-typography">Yes|No</span>`.
 *
 * Selectors are role-based or placeholder-driven — never positional or ID-
 * based — so they survive Blazor's per-render id churn and benign DOM
 * reordering. Each fill helper is scoped to a question card located by
 * its visible prompt text, so questions can be answered in any order.
 */
export class DemoPage extends BasePage {
  readonly heading: Locator;
  readonly form: Locator;
  readonly questionCards: Locator;

  constructor(page: Page) {
    super(page);
    // The heading now shows the template name dynamically (no longer static "Demo Checklist")
    // Select the first h3, which is the template name heading
    this.heading = page.locator('h3').first();
    // The submission form wraps every numbered question. Scoping helpers to
    // the form keeps the global Help drawer / FAB out of locator results.
    this.form = page.locator('form[method="post"]');
    // Each question is rendered as an outlined MudPaper with the numbered
    // prompt + response control. Scoping inside the form excludes other
    // outlined papers on the page (chips, drawer surfaces).
    this.questionCards = this.form.locator('.mud-paper.mud-paper-outlined');
  }

  /**
   * Wait for the Demo runtime to actually swap into the DOM. Calling
   * `clickQrCode()` on the editor returns as soon as the URL changes, but
   * the Blazor component for the demo can still be rendering — assertions
   * that fire before this resolves see the editor canvas.
   *
   * We wait for: URL match → the template name heading (h3) → at least one
   * question card. All three are required because (a) the URL flips on
   * route announcement before render, (b) the heading appears before the
   * form hydrates, and (c) chip text alone can briefly appear without the
   * questions.
   */
  async waitForReady(templateName?: string): Promise<void> {
    await expect(this.page).toHaveURL(/\/Templates\/Demo\//);  
    await expect(this.heading).toBeVisible({ timeout: 20000 });
    // If templateName is provided, also wait for it to be visible in the heading
    if (templateName) {
      await expect(this.heading.filter({ hasText: templateName })).toBeVisible({ timeout: 10000 });
    }
    await expect(this.questionCards.first()).toBeVisible({ timeout: 15000 });
    // Blazor occasionally re-hydrates after the first paint. networkidle
    // settles after the WASM finishes its post-mount work so subsequent
    // clicks land on stable DOM.
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Locate the question card (an outlined MudPaper) whose prompt text
   * matches `questionText`. Filtering by visible text is more robust than
   * positional indexing because Yes/No follow-up branches can re-order
   * cards across runs.
   */
  questionCard(questionText: string | RegExp): Locator {
    return this.questionCards.filter({ hasText: questionText }).first();
  }

  /**
   * Assert a question with `questionText` is rendered on the demo page.
   * Useful as a smoke check after `waitForReady` for the primary question
   * the test cares about.
   */
  async expectQuestionVisible(questionText: string | RegExp, timeout = 10000): Promise<void> {
    await expect(this.questionCard(questionText)).toBeVisible({ timeout });
  }

  /**
   * Fill a Text-typed Question card. Locates the card by its prompt text,
   * then targets the placeholder-driven `Start typing...` input inside it.
   * Asserts the value was committed (Blazor `@bind-Value` is on `change`,
   * so we blur after fill).
   */
  async fillTextAnswer(questionText: string | RegExp, value: string): Promise<void> {
    const card = this.questionCard(questionText);
    await expect(card).toBeVisible({ timeout: 10000 });
    const input = card.locator('input[placeholder="Start typing..."]').first();
    await input.waitFor({ state: 'visible', timeout: 5000 });
    await input.fill(value);
    await input.evaluate((el) => {
      el.dispatchEvent(new Event('change', { bubbles: true }));
      (el as HTMLInputElement).blur();
    });
    await expect(input).toHaveValue(value, { timeout: 5000 });
  }

  /**
   * Fill a Number-typed Question card.
   *
   * The MudNumericField has its own input parser that rejects values
   * arriving via Playwright's `fill` (which sets `el.value` and fires a
   * single `input` event). The parser sees the bind side update before
   * its converter runs and the field renders "Not a valid number" with
   * an empty value. Typing character-by-character via `pressSequentially`
   * matches a real user's input pattern: each keystroke fires a `keydown`
   * + `input` event the parser handles cleanly, and the value commits.
   *
   * After typing, blur to fire `change` so Blazor's `@bind-Value` commits.
   */
  async fillNumberAnswer(questionText: string | RegExp, value: number | string): Promise<void> {
    const card = this.questionCard(questionText);
    await expect(card).toBeVisible({ timeout: 10000 });
    const input = card.locator('input[placeholder="Enter a number..."]').first();
    await input.waitFor({ state: 'visible', timeout: 5000 });
    await input.click();
    // Clear any prior value with Ctrl+A → Delete; `fill('')` would race
    // the same parser and leave the field in an inconsistent state.
    await input.press('ControlOrMeta+a');
    await input.press('Delete');
    await input.pressSequentially(String(value), { delay: 30 });
    await input.evaluate((el) => (el as HTMLInputElement).blur());
    await expect(input).toHaveValue(String(value), { timeout: 5000 });
  }

  /**
   * Pick a day in a Date-typed Question's MudDatePicker. The input itself
   * is `readonly`, so we click the adornment `button[aria-label="Open"]` to
   * surface the popover, then click the requested day. Day buttons are
   * `button.mud-picker-calendar-day` with the day number as accessible name.
   *
   * `day` is the day-of-month to click in the *currently displayed* month
   * (defaults to today's day, which is always present in the calendar grid).
   * Scope is intentionally narrow — this is a smoke test of the date control,
   * not a full date-arithmetic exercise.
   */
  async pickDate(questionText: string | RegExp, day?: number): Promise<void> {
    const card = this.questionCard(questionText);
    await expect(card).toBeVisible({ timeout: 10000 });
    const input = card.locator('input[placeholder="Select a date..."]').first();
    await expect(input).toBeVisible({ timeout: 5000 });
    const openBtn = card.locator('button[aria-label="Open"]').first();
    await openBtn.click();
    // The MudPicker popover is rendered at the page root (portal) — so the
    // day buttons live outside the card, and we look them up from `page`.
    // Skip buttons with mud-hidden class (padding days from other months).
    const targetDay = day ?? new Date().getDate();
    const dayButton = this.page
      .locator('.mud-picker-popover-paper:visible button.mud-picker-calendar-day:not(.mud-hidden)')
      .filter({ hasText: new RegExp(`^${targetDay}$`) })
      .first();
    await dayButton.waitFor({ state: 'visible', timeout: 5000 });
    await dayButton.click();
    // The popover closes itself after a day is picked; wait for it to
    // disappear so the next interaction doesn't race the teardown.
    await this.page
      .locator('.mud-picker-popover-paper:visible')
      .first()
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => {});
    // The input is readonly; assert via its `value` attribute, which
    // MudDatePicker sets after binding commits.
    await expect(input).not.toHaveValue('', { timeout: 5000 });
  }

  /**
   * Select Yes or No on a YesNo card. The radios are role-recognised by
   * their adjacent `<span>Yes</span>` / `<span>No</span>` MudTypography
   * label, so `getByRole('radio', { name: /^yes$/i })` is stable.
   *
   * MudRadio renders the visible icon as an SVG over the actual `<input
   * type="radio">`, so a real mouse click on the icon dispatches normally
   * but the input's `change` event is what Blazor binds to. `radio.check()`
   * routes through Playwright's check-action which targets the input and
   * fires `change`, avoiding the icon-click race.
   */
  async answerYesNo(questionText: string | RegExp, choice: 'Yes' | 'No'): Promise<void> {
    const card = this.questionCard(questionText);
    await expect(card).toBeVisible({ timeout: 10000 });
    const radio = card.getByRole('radio', { name: new RegExp(`^${choice}$`, 'i') }).first();
    await radio.waitFor({ state: 'visible', timeout: 5000 });
    await radio.check();
    await expect(radio).toBeChecked({ timeout: 5000 });
  }

  /**
   * Convenience: assert that the demo's number-of-questions matches what
   * the spec authored. Useful as a one-liner sanity check before filling.
   */
  async expectQuestionCount(count: number): Promise<void> {
    await expect(this.questionCards).toHaveCount(count, { timeout: 10000 });
  }
}
