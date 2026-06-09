import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { sortableDrag } from '../utils/sortableDrag';
import { connectPorts } from '../utils/connectNodes';

/**
 * Widget types available in the template editor's Widget Library.
 * Values are the `data-widget-type` attribute on each .drag-widget-header.
 */
export type WidgetType =
  | 'Question'
  | 'YesNoCard'
  | 'Multiline'
  | 'Signature'
  | 'Heading'
  | 'Image'
  | 'RichText'
  | 'Resource'
  | 'Notification';

/**
 * Page Object for the Templates editor (/Templates/Edit/{id}).
 *
 * Drag from the left Widget Library to the canvas uses SortableJS 1.15 with
 * forceFallback:true. After a drop succeeds, Blazor opens a configuration
 * drawer on the right; the new diagram node is only rendered after the user
 * fills the form and clicks Save in that drawer. So `dragWidget` is asserted
 * by waiting for the config drawer, not by counting `.diagram-node`.
 */
export class TemplatesPage extends BasePage {
  readonly canvas: Locator;
  readonly widgetLibrary: Locator;
  readonly configDrawer: Locator;
  readonly configDrawerSaveButton: Locator;
  readonly configDrawerCancelButton: Locator;

  constructor(page: Page) {
    super(page);
    // The drag-and-drop *destination* registered with SortableJS is the
    // outer #template-admin-diagram-canvas.diagram-container — `.diagram-canvas`
    // is the inner SVG/HTML rendering layer, which has no Sortable instance and
    // doesn't reliably bubble drag events up to the destination. Targeting the
    // container directly makes drops land on the Sortable owner element.
    this.canvas = page.locator('#template-admin-diagram-canvas');
    // The library aside renders its widgets in three sibling SortableJS groups
    // (Inputs / Static / Actions), so `.widget-library-sortable` matches 3
    // elements. We only use this locator as a hydration sentinel — `.first()`
    // is sufficient, and `dragWidget` waits per-widget on the exact source
    // before driving the drag.
    this.widgetLibrary = page.locator('.widget-library-sortable').first();
    this.configDrawer = page.locator('aside.mud-drawer-pos-right.mud-drawer-temporary.mud-drawer--open');
    this.configDrawerSaveButton = this.configDrawer.getByRole('button', { name: /save/i });
    this.configDrawerCancelButton = this.configDrawer.getByRole('button', { name: /cancel/i });
  }

  /**
   * Open the templates list. Checkster auto-redirects to /Templates/Edit/{id}
   * for the most recently edited template, so callers usually want
   * `gotoEdit(id)` directly.
   */
  async goto(): Promise<void> {
    await this.navigate('/templates');
    await this.waitForPageLoad();
  }

  /**
   * Open a specific template's editor.
   */
  async gotoEdit(templateId: string): Promise<void> {
    await this.navigate(`/Templates/Edit/${templateId}`);
    await this.canvas.waitFor({ state: 'visible', timeout: 20000 });
    // Wait for the widget library to hydrate
    await this.widgetLibrary.waitFor({ state: 'visible', timeout: 10000 });
  }

  /**
   * The Templates editor is laid out for >=1600px viewports — the right-side
   * config drawer overlaps the canvas at 1280px and blocks drops. Tests should
   * call this in beforeEach (or set viewport in the spec).
   */
  async ensureWideViewport(): Promise<void> {
    const size = this.page.viewportSize();
    if (!size || size.width < 1600 || size.height < 900) {
      await this.page.setViewportSize({ width: 1920, height: 1080 });
    }
  }

  /**
   * Close the right-side config drawer (which auto-opens after a drop or
   * when a node is selected). Clicks an empty area of the canvas to deselect.
   */
  async closeConfigDrawer(): Promise<void> {
    if (!(await this.configDrawer.isVisible())) return;

    // Prefer Cancel — a bare canvas click does not always dismiss drawers
    // that opened in a half-configured state (e.g. Signature surface-check).
    await this.configDrawerCancelButton
      .evaluate((el) => (el as HTMLButtonElement).click())
      .catch(() => {});
    try {
      await expect(this.configDrawer).toBeHidden({ timeout: 3000 });
      return;
    } catch {
      const box = await this.canvas.boundingBox();
      if (!box) return;
      await this.page.mouse.click(box.x + 30, box.y + box.height - 30);
      await this.configDrawer.waitFor({ state: 'hidden', timeout: 5000 });
    }
  }

  /**
   * Drag a widget from the Widget Library onto the canvas.
   *
   * `dropAt` is in viewport coordinates. If omitted, drops in the lower-center
   * of the canvas (well clear of the existing Start/Text seed nodes near the top).
   *
   * After this call, Blazor opens the widget's configuration drawer on the
   * right — assert with `expectConfigDrawerOpen(widgetLabel)`.
   */
  async dragWidget(
    widgetType: WidgetType,
    dropAt?: { x: number; y: number }
  ): Promise<void> {
    const source = this.page.locator(
      `.drag-widget-header[data-widget-type="${widgetType}"]`
    );
    await source.waitFor({ state: 'visible', timeout: 10000 });
    await this.canvas.waitFor({ state: 'visible', timeout: 10000 });

    // Blazor renders the canvas DOM before its OnAfterRenderAsync JS-interop
    // attaches the SortableJS destination. After navigation or `addTemplate`,
    // the canvas is visible but `Sortable.get(container)` can still be null
    // for a few hundred ms. Poll until the instance + onAdd are wired before
    // we synthesize the drop.
    await this.page.waitForFunction(
      () => {
        const el = document.querySelector('#template-admin-diagram-canvas');
        if (!el) return false;
        const lib = (window as unknown as { Sortable?: { get: (e: Element) => unknown } }).Sortable;
        const inst = lib?.get?.(el) as { options?: { onAdd?: unknown } } | null;
        return !!inst && typeof inst.options?.onAdd === 'function';
      },
      null,
      { timeout: 15000 }
    );

    // The Templates editor wires the canvas as a SortableJS destination
    // (group "template-admin-widgets") on `#template-admin-diagram-canvas`,
    // with `forceFallback:true`. Its `onAdd` handler reads `evt.item.dataset.widgetType`
    // + `evt.originalEvent.clientX/Y` and calls the Blazor entry point
    // `OnSidebarWidgetDropped(widgetType, clientX, clientY)`. The handler is
    // the only thing that opens the config drawer.
    //
    // Driving a real `page.mouse` drag through SortableJS's fallback hit-test
    // is brittle in this environment — the canvas extends below the viewport,
    // pointer events on the inner SVG render layer don't reliably bubble to
    // the Sortable owner, and the threshold/timing tolerances are tight. We
    // saw repeated failures where `pointermove`/`pointerup` fired but the
    // destination's `onAdd` never ran, leaving Heading visually `.sortable-chosen`
    // and no drawer ever opening.
    //
    // Instead, invoke the destination's `onAdd` directly with a synthesized
    // item carrying the right `data-widget-type` and a `clientX/Y` matching
    // the desired drop position. This is the same code path the real drag
    // would have hit and is what the helper docs in templates.md describe as
    // the canonical entry point. Per-widget visibility is still asserted via
    // `source.waitFor` above so we fail fast if the library hasn't hydrated.
    const box = await this.canvas.boundingBox();
    if (!box) throw new Error('canvas not visible');
    // Spread successive drops along a single horizontal row, so chain-style
    // tests (`connectNodesByIndex(i, i+1)` for i=0..n-1) get short adjacent
    // wires. Stacked or grid-wrapped layouts make later connections fail
    // because the diagram-engine's hit-test gets confused by long diagonal
    // drags that cross over intermediate nodes' bounding boxes.
    const existingNodes = await this.getNodeCount();
    const col = Math.max(existingNodes - 1, 0); // -1 to skip the Start node
    // Start node sits at the upper-left of the canvas (its right output port
    // is around canvas-x≈340). Begin the drop column well to its right so the
    // chain Start → node[1] → node[2] … flows left-to-right and connections
    // go forward (source.x < target.x), which the runtime/demo treats as a
    // valid wired flow. Spacing is sized to fit up to 7 chained nodes within
    // the ~1600px canvas width (daily-life specs commit up to 6 inputs).
    // Spacing is sized to keep nodes well-separated for reliable port hit-tests
    // while still fitting up to ~5 chained nodes within the ~1600px canvas
    // width. For longer chains the rightmost nodes can overflow the canvas
    // boundary — those test scenarios should consider a custom `dropAt`
    // arrangement.
    const target = dropAt ?? {
      x: box.x + 420 + col * 280,
      y: box.y + 80,
    };

    // Invoking `onAdd` synchronously calls Blazor's JS interop, but the
    // drawer-open is driven by a render cycle on the C# side. On the very
    // first drop after `addTemplate` (the editor having just hydrated), the
    // JS interop call occasionally returns successfully without the C#
    // handler having actually fired — we see Sortable.get(canvas).options.
    // onAdd present, the call dispatched, and yet the drawer never opens.
    //
    // Self-heal: after invoking onAdd, give the drawer a short window to
    // appear; if it doesn't, the call was a no-op (Blazor wasn't ready),
    // so retry up to MAX_ATTEMPTS times. Each redrop synthesises a fresh
    // fakeItem and clientX/Y so SortableJS treats it as an independent
    // drop event rather than a dedupe of the same source ref.
    const dropOnce = async (): Promise<void> => {
      await this.page.evaluate(
        ({ widgetType, x, y }) => {
          const container = document.querySelector(
            '#template-admin-diagram-canvas'
          ) as HTMLElement | null;
          if (!container) throw new Error('diagram-container not found');
          const SortableLib = (window as unknown as { Sortable?: { get: (el: Element) => unknown } }).Sortable;
          const inst = SortableLib?.get(container) as { options: { onAdd?: (evt: unknown) => void } } | null;
          if (!inst || typeof inst.options.onAdd !== 'function') {
            throw new Error('SortableJS instance / onAdd not found on diagram-container');
          }
          const fakeItem = document.createElement('div');
          fakeItem.dataset.widgetType = widgetType;
          container.appendChild(fakeItem);
          inst.options.onAdd({
            item: fakeItem,
            originalEvent: { clientX: x, clientY: y },
          });
        },
        { widgetType, x: target.x, y: target.y }
      );
    };

    const MAX_ATTEMPTS = 3;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await dropOnce();
      try {
        await expect(this.configDrawer).toBeVisible({ timeout: 3500 });
        return;
      } catch {
        if (attempt === MAX_ATTEMPTS - 1) {
          throw new Error(
            `dragWidget(${widgetType}): config drawer never opened after ${MAX_ATTEMPTS} drop attempts — Blazor interop may not have hydrated`
          );
        }
        // Brief settle so the JS-interop queue drains and any half-rendered
        // drawer state tears down before the next attempt.
        await this.page.waitForTimeout(300);
      }
    }
  }

  /**
   * Assert the config drawer opened for a specific widget type. The drawer's
   * header text matches the widget label (e.g. "Yes/No", "Question").
   */
  async expectConfigDrawerOpen(widgetLabel: string | RegExp): Promise<void> {
    await expect(this.configDrawer).toBeVisible({ timeout: 10000 });
    const header = this.configDrawer.locator('.config-drawer-title, strong').first();
    await expect(header).toContainText(widgetLabel as string, { timeout: 5000 });
  }

  /**
   * Count of rendered diagram nodes (Start + any saved widgets).
   * Note: a freshly dropped widget only counts after Save in the config drawer.
   */
  async getNodeCount(): Promise<number> {
    return this.page.locator('.diagram-node').count();
  }

  // ─── List page / Add Template ────────────────────────────────────────────────

  /**
   * Open the name/description form for creating a template from the list page.
   * Assumes caller is already on `/templates` (use `goto()` first).
   *
   * The list page header "+" button opens a **Create New Template** chooser
   * (Browse Library / Describe Checklist / From Scratch). Automation picks
   * **From Scratch**, then waits for the MudDialog that exposes the Name and
   * Description fields.
   */
  async openAddTemplateDialog(): Promise<Locator> {
    const addBtn = this.page
      .locator('button:has(svg path[d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"])')
      .first();
    await addBtn.click();

    const chooserDialog = this.page.getByRole('dialog', { name: /Create New Template/i });
    await chooserDialog.waitFor({ state: 'visible', timeout: 10000 });
    await chooserDialog.getByRole('heading', { name: /^From Scratch$/i }).click();

    const formDialog = this.page
      .locator('.mud-dialog')
      .filter({ has: this.page.getByRole('textbox', { name: /name/i }) });
    await formDialog.waitFor({ state: 'visible', timeout: 10000 });
    return formDialog;
  }

  /**
   * Create a new template from the list page.
   *
   * Fills the create-template form (Name + optional Description) after choosing
   * **From Scratch** in the chooser, clicks Save, and waits for the redirect to
   * waits for the redirect to `/Templates/Edit/{id}`. Returns the new
   * template's ID parsed from the URL — useful for cleanup or follow-up
   * navigation.
   */
  async addTemplate(name: string, description?: string): Promise<string> {
    const dialog = await this.openAddTemplateDialog();
    await dialog.getByRole('textbox', { name: /name/i }).fill(name);
    if (description) {
      await dialog.getByRole('textbox', { name: /description/i }).fill(description);
    }
    await dialog.getByRole('button', { name: /create template/i }).click();
    await this.page.waitForURL(/\/Templates\/Edit\//, { timeout: 15000 });
    // Wait for editor hydration (canvas + library both visible)
    await this.canvas.waitFor({ state: 'visible', timeout: 20000 });
    await this.widgetLibrary.waitFor({ state: 'visible', timeout: 10000 });
    const url = this.page.url();
    const match = url.match(/\/Templates\/Edit\/([^/?#]+)/);
    if (!match) throw new Error(`addTemplate: could not parse template id from ${url}`);
    return match[1];
  }

  // ─── Config drawer interactions ──────────────────────────────────────────────

  /**
   * Fill the "Question text..." input in the currently-open config drawer.
   * Used for Yes/No, Question, and Multiline widgets — they all expose a
   * single placeholder-driven question text field at the top of the drawer.
   *
   * Blazor's `@bind-Value` commits on `change` (i.e. blur), not `input`. A
   * bare `fill` followed immediately by Save races the binding: the click
   * handler fires before the field has blurred, so the model still has the
   * old (empty) value and the persisted question text is blank — the demo
   * preview then renders "1. *" with no prompt. Dispatching a synthetic
   * `change` + `blur` after fill forces Blazor to commit before Save.
   *
   * For widgets like `Question` this used to work incidentally because
   * `selectResponseType` clicks a different control immediately after,
   * which blurred the question input. `YesNoCard` has no follow-up control,
   * which is why it surfaced the bug.
   */
  async fillQuestionText(text: string): Promise<void> {
    const field = this.configDrawer.locator('input[placeholder="Question text..."]').first();
    await field.waitFor({ state: 'visible', timeout: 5000 });
    await field.fill(text);
    await field.evaluate((el) => {
      el.dispatchEvent(new Event('change', { bubbles: true }));
      (el as HTMLInputElement).blur();
    });
  }

  /**
   * Save the open config drawer. Waits for it to close and a node count
   * change is *not* asserted here — callers who care should snapshot
   * `getNodeCount()` before calling this and re-check after.
   */
  async saveConfigDrawer(): Promise<void> {
    // Use a DOM-level click rather than `locator.click()`. Real mouse events
    // (Playwright's default) race against MudBlazor's Blazor render cycle:
    // the Save handler can fire against a model that hasn't yet committed the
    // ResponseType from the previous MudSelect option click, and silently
    // no-ops, leaving the drawer open. A direct `HTMLElement.click()` runs
    // synchronously *after* whatever Blazor work the previous interactions
    // queued — confirmed via live MCP-browser repro that this consistently
    // closes the drawer where mouse-click intermittently does not.
    await this.configDrawerSaveButton.waitFor({ state: 'visible', timeout: 5000 });
    await this.configDrawerSaveButton.evaluate((el) => (el as HTMLButtonElement).click());
    await expect(this.configDrawer).toBeHidden({ timeout: 10000 });
  }

  /**
   * Cancel the open config drawer (no save). Mirrors `saveConfigDrawer`
   * with the same DOM-level click pattern: a real mouse click on Cancel
   * can land while Blazor's diff-render of the drawer is still settling
   * after a fresh drop, leaving the drawer visibly open even though the
   * click ostensibly succeeded. `HTMLElement.click()` runs after any
   * queued Blazor work and reliably closes the drawer. If the first
   * click somehow no-ops, a second attempt almost always recovers; we
   * retry once before failing the helper.
   */
  async cancelConfigDrawer(): Promise<void> {
    await this.configDrawerCancelButton.waitFor({ state: 'visible', timeout: 5000 });
    await this.configDrawerCancelButton.evaluate((el) => (el as HTMLButtonElement).click());
    try {
      await expect(this.configDrawer).toBeHidden({ timeout: 5000 });
    } catch {
      await this.configDrawerCancelButton.evaluate((el) => (el as HTMLButtonElement).click());
      await expect(this.configDrawer).toBeHidden({ timeout: 10000 });
    }
  }

  /**
   * Drop a widget AND save its config drawer in one step, with the widget's
   * primary question/heading text. Returns the new node count for assertions.
   *
   * For the `Question` widget, the drawer also exposes a required "Select
   * Response type" MudSelect dropdown (Checkbox / Number / Text / Rating /
   * Dropdown / Rich text / Date). Pass it via `responseType`. YesNo and other
   * widgets do not have this field — leave it undefined.
   *
   * Note: this helper is for widgets whose primary input is keyed by
   * `placeholder="Question text..."` (Question + YesNoCard). For Multiline
   * use `addAndSaveMultilineWidget` instead — Multiline's first input is a
   * `Section title...` field, not a question.
   */
  async addAndSaveQuestionWidget(
    widgetType: WidgetType,
    questionText: string,
    responseType?: 'Checkbox' | 'Number' | 'Text' | 'Rating' | 'Dropdown' | 'Rich text' | 'Date'
  ): Promise<number> {
    const before = await this.getNodeCount();
    await this.dragWidget(widgetType);
    await expect(this.configDrawer).toBeVisible({ timeout: 10000 });
    await this.fillQuestionText(questionText);
    if (responseType) {
      await this.selectResponseType(responseType);
    }
    await this.saveConfigDrawer();
    // Blazor renders the new node after the drawer closes — wait for it.
    await expect.poll(() => this.getNodeCount(), { timeout: 10000 }).toBe(before + 1);
    return before + 1;
  }

  /**
   * Drop a Multiline Form widget AND save its drawer. Multiline's required
   * primary input is `Section title...` (not `Question text...`).
   */
  async addAndSaveMultilineWidget(sectionTitle: string): Promise<number> {
    const before = await this.getNodeCount();
    await this.dragWidget('Multiline');
    await expect(this.configDrawer).toBeVisible({ timeout: 10000 });

    // Section 1 — required: fill the section title.
    const titleField = this.configDrawer
      .locator('input[placeholder="Section title..."]')
      .first();
    await titleField.waitFor({ state: 'visible', timeout: 5000 });
    await titleField.fill(sectionTitle);

    // Section 2 — required: at least one form line. The drawer exposes a
    // sub-form ("Question text" input + Input-type select + Add button) that
    // appends a line to the Multiline. The "Add" button is disabled until the
    // line's question text is filled. Without at least one line, Save silently
    // no-ops because Section 2 ("Configure Form Lines") fails validation.
    const lineQuestion = this.configDrawer
      .locator('input[placeholder="Question text"]')
      .first();
    await lineQuestion.waitFor({ state: 'visible', timeout: 5000 });
    await lineQuestion.fill(`${sectionTitle} — line 1`);

    const addLineBtn = this.configDrawer
      .getByRole('button', { name: /^add$/i })
      .first();
    await expect(addLineBtn).toBeEnabled({ timeout: 5000 });
    await addLineBtn.evaluate((el) => (el as HTMLButtonElement).click());

    await this.saveConfigDrawer();
    await expect.poll(() => this.getNodeCount(), { timeout: 10000 }).toBe(before + 1);
    return before + 1;
  }

  /**
   * Open the "Select Response type" MudSelect inside the open Question
   * drawer and pick an option by its visible label. Required because the
   * Question widget's Save is gated on this dropdown having a value.
   *
   * Why this is so defensive:
   *   The Question drawer holds three MudSelects (Response type, Assign-to
   *   user, Assign-to position). Click events on a MudSelect *toggle* the
   *   popover, so two interactions in quick succession (Blazor's diff
   *   re-render firing while the Sortable drop's render is still settling)
   *   can land while the popover is mid-fade and end up closing what we
   *   meant to open. A simple click+wait races this and surfaces as
   *   "MudSelect option list never appeared".
   *
   *   Strategy:
   *     1. Scroll the wrapper into view so click coordinates are stable.
   *     2. Click the wrapper element (not the read-only input) — clicks on
   *        the input occasionally bubble to the parent twice in fallback
   *        mode and immediately re-toggle.
   *     3. Poll for the option list. If it doesn't appear, press Escape to
   *        clear any half-open popover state, then try the keyboard
   *        fallback (`focus + ArrowDown`), which MudSelect handles via its
   *        own KeyDown handler — independent of the click race.
   *     4. Final fallback: a second click after a short settle.
   */
  async selectResponseType(label: string): Promise<void> {
    const wrapper = this.configDrawer.locator('.mud-select').first();
    await wrapper.waitFor({ state: 'visible', timeout: 5000 });
    await wrapper.scrollIntoViewIfNeeded();

    const selectInput = wrapper.locator('input.mud-input-slot').first();
    
    // Try to find the option using multiple strategies.
    // Start with getByRole for semantic HTML, fall back to class-based selectors.
    const getOptionLocator = () => {
      // First try the role-based selector for proper ARIA markup
      return this.page.getByRole('option', { name: new RegExp(label, 'i') });
    };

    const tryOpen = async (open: () => Promise<void>, settleMs = 2500): Promise<boolean> => {
      await open();
      try {
        const optionLocator = getOptionLocator();
        await optionLocator.first().waitFor({ state: 'visible', timeout: settleMs });
        return true;
      } catch {
        return false;
      }
    };

    // Attempt 1 — wrapper click is the canonical interaction.
    let opened = await tryOpen(async () => {
      await wrapper.click();
    });

    // Attempt 2 — if a partial popover may be lingering, dismiss with
    // Escape and try the keyboard route, which MudSelect treats as a
    // separate code path from the click toggle.
    if (!opened) {
      await this.page.keyboard.press('Escape').catch(() => {});
      opened = await tryOpen(async () => {
        await selectInput.focus();
        await this.page.keyboard.press('ArrowDown');
      });
    }

    // Attempt 3 — re-click the wrapper after the popover layer has had
    // time to fully tear down.
    if (!opened) {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page
        .locator('.mud-popover-open')
        .first()
        .waitFor({ state: 'hidden', timeout: 2000 })
        .catch(() => {});
      opened = await tryOpen(async () => {
        await wrapper.click();
      }, 5000);
    }

    if (!opened) {
      throw new Error(
        `selectResponseType: option "${label}" never became visible after 3 open attempts`
      );
    }

    // Click the option once we've confirmed it's visible
    const optionLocator = getOptionLocator();
    await optionLocator.first().click();

    // Wait for the popover list to tear down. MudPopover teardown is async;
    // a subsequent Save click that races the teardown can land before the
    // bound ResponseType has been committed and the drawer stays open.
    await this.page
      .locator('.mud-popover-open')
      .first()
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => {});

    // Confirm the selected label is reflected in the MudSelect's display so
    // we know Blazor has committed before saveConfigDrawer runs.
    await expect(wrapper).toContainText(label, { timeout: 5000 }).catch(() => {});
  }

  /**
   * Dismiss panels that overlap the diagram canvas and steal pointer events
   * during port-to-port connection drags (Help rail, config drawer).
   *
   * Deliberately does NOT click "Zoom to fit". Fit is two-sided and harmful
   * here: with a couple of clustered nodes it zooms *in* to ~865%, where the
   * ports grow larger than the usable region — panPortsIntoView can then never
   * satisfy "fits", and because every retry re-fit re-creates the over-zoom,
   * the 2-node connect blew the 120s test budget. Leaving the view at its
   * native zoom keeps the ports a sane size; panPortsIntoView handles bringing
   * the specific pair into reach (and ensurePortsInView still guards the rare
   * over-zoom case by zooming out).
   */
  async prepareCanvasForConnection(): Promise<void> {
    const closeHelp = this.page.getByRole('button', { name: /close help/i });
    if (await closeHelp.isVisible().catch(() => false)) {
      await closeHelp.evaluate((el) => (el as HTMLButtonElement).click());
    }

    await this.closeConfigDrawer();
  }

  /**
   * Pan the diagram by dragging an empty patch of canvas. Confirmed by probe:
   * the canvas pans grab-style — content follows the drag (drag right → content
   * moves right), roughly 1:1; mouse-wheel-X does nothing. The grab point is the
   * lower band of the canvas, clear of the widget-library strip, where the
   * (top-row) nodes never sit.
   */
  async panCanvas(dx: number, dy: number): Promise<void> {
    const cb = await this.canvas.boundingBox();
    const vp = this.page.viewportSize();
    if (!cb || !vp) return;
    const lib = await this.widgetLibrary.boundingBox().catch(() => null);
    const libRight = lib ? lib.x + lib.width : cb.x;
    const right = Math.min(cb.x + cb.width, vp.width);
    const px = Math.min((libRight + right) / 2, vp.width - 80);
    const py = Math.min(cb.y + cb.height - 80, vp.height - 60);
    await this.page.mouse.move(px, py);
    await this.page.mouse.down();
    await this.page.mouse.move(px + dx, py + dy, { steps: 18 });
    await this.page.mouse.up();
    await this.page.waitForTimeout(300);
  }

  /**
   * Pan the diagram until both ports sit inside the reachable region.
   *
   * Zoom-to-fit parks the leftmost nodes of a wide chain *under* the 320px
   * widget-library drawer (traced: ports at x≈382/484, library right ≈580), so
   * the connection drag lands on the library instead of the port. Zoom-out is
   * anchored off-screen-left and only makes it worse, and collapsing the library
   * crashes Blazor — but dragging empty canvas pans reliably. Measure the ports,
   * pan to bring them clear of the library / viewport edges, and re-measure
   * (the pan ratio isn't exactly 1:1, so iterate). Adjacent-node ports are only
   * ~100px apart, so they always fit the region together; this returns
   * immediately when they already do (e.g. the centred pairs of a chain, or the
   * over-zoom case after ensurePortsInView).
   */
  async panPortsIntoView(source: Locator, target: Locator): Promise<void> {
    const M = 45;
    for (let i = 0; i < 8; i++) {
      const cb = await this.canvas.boundingBox();
      const vp = this.page.viewportSize();
      if (!cb || !vp) return;
      const lib = await this.widgetLibrary.boundingBox().catch(() => null);
      const libRight = lib ? lib.x + lib.width : cb.x;
      const left = Math.max(cb.x, libRight) + M;
      const right = Math.min(cb.x + cb.width, vp.width) - M;
      const top = Math.max(cb.y, 0) + M;
      const bottom = Math.min(cb.y + cb.height, vp.height) - M;
      const s = await source.boundingBox().catch(() => null);
      const t = await target.boundingBox().catch(() => null);
      if (!s || !t) return;
      const minX = Math.min(s.x, t.x);
      const maxX = Math.max(s.x + s.width, t.x + t.width);
      const minY = Math.min(s.y, t.y);
      const maxY = Math.max(s.y + s.height, t.y + t.height);
      let dx = 0;
      let dy = 0;
      if (minX < left) dx = left - minX + 25;
      else if (maxX > right) dx = right - maxX - 25;
      if (minY < top) dy = top - minY + 25;
      else if (maxY > bottom) dy = bottom - maxY - 25;
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      await this.panCanvas(dx, dy);
    }
  }

  /**
   * Wait until a locator's bounding box stops moving (two consecutive reads
   * agree within 1px), or `timeout` elapses. Used to let a canvas zoom/pan
   * animation settle before a position-sensitive mouse drag.
   */
  async waitForLocatorStable(loc: Locator, timeout = 2500): Promise<void> {
    let prev = await loc.boundingBox().catch(() => null);
    const start = Date.now();
    while (Date.now() - start < timeout) {
      await this.page.waitForTimeout(120);
      const cur = await loc.boundingBox().catch(() => null);
      if (
        prev &&
        cur &&
        Math.abs(prev.x - cur.x) < 1 &&
        Math.abs(prev.y - cur.y) < 1
      ) {
        return;
      }
      prev = cur;
    }
  }

  /**
   * Zoom out until both ports lie fully inside the canvas viewport.
   *
   * Zoom-to-fit is two-sided: long chains zoom *out* to fit everything (good),
   * but a couple of clustered nodes (Start + one widget) zoom *in* hard — we've
   * observed ~865%, ballooning the target node and its left port off the right
   * edge (often under the config drawer), so the port-to-port drag can never
   * land. Reading the zoom `%` readout is fragile (step size varies); instead
   * measure the real thing — drive "Zoom out" until both port boxes fit inside
   * the canvas box. When the fit already sits everything on-screen this returns
   * on the first check and is a no-op.
   *
   * NOTE: this handles the over-zoom (few clustered nodes) case. It does NOT
   * solve wide multi-node chains (e.g. daily-life scenarios). Conclusively
   * traced: with 5 nodes, zoom-to-fit settles at ~131% and parks the two
   * leftmost nodes' ports at x≈386 / x≈483 — both *under* the 320px
   * widget-library drawer (right edge ≈575), so the connection drag lands on
   * the library, not the port. The available levers all dead-end: "Zoom out"
   * is anchored off-screen-left so it slides those nodes further off; and
   * collapsing the library tears down Blazor-managed DOM and severs SignalR
   * ("Target page has been closed"). The real fix is to pan the specific pair
   * out from under the library before dragging — best done with live/headed
   * debugging to pin down the diagram's pan gesture.
   */
  async ensurePortsInView(source: Locator, target: Locator): Promise<void> {
    const zoomOut = this.page.getByRole('button', { name: /zoom out/i });
    for (let i = 0; i < 20; i++) {
      const canvasBox = await this.canvas.boundingBox();
      const sourceBox = await source.boundingBox().catch(() => null);
      const targetBox = await target.boundingBox().catch(() => null);
      if (!canvasBox) return;
      const inside = (r: { x: number; y: number; width: number; height: number } | null) =>
        !!r &&
        r.x >= canvasBox.x &&
        r.y >= canvasBox.y &&
        r.x + r.width <= canvasBox.x + canvasBox.width &&
        r.y + r.height <= canvasBox.y + canvasBox.height;
      if (inside(sourceBox) && inside(targetBox)) return;
      if (!(await zoomOut.isVisible().catch(() => false))) return;
      await zoomOut.evaluate((el) => (el as HTMLButtonElement).click());
      await this.page.waitForTimeout(100);
    }
  }

  /**
   * Connect node[from] → node[to] via the right-output / left-input ports.
   * Indices reflect DOM order in `.diagram-node` (Start is typically 0).
   *
   * On success, an SVG `g.diagram-link.attached` element is appended to the
   * canvas. Pre-/post-count via `getEdgeCount()` to assert.
   */
  async connectNodesByIndex(fromIndex: number, toIndex: number): Promise<void> {
    const nodes = this.page.locator('.diagram-node');
    await nodes.nth(fromIndex).locator('.diagram-port.right').first().waitFor({ state: 'visible', timeout: 5000 });
    await nodes.nth(toIndex).locator('.diagram-port.left').first().waitFor({ state: 'visible', timeout: 5000 });

    const before = await this.getEdgeCount();

    // The connection drag is layout-sensitive: a port can shift mid-drag if
    // a previous drop's render is still settling, an `expect.poll` keeps the
    // canvas re-rendering, or the canvas grows past the viewport. A single
    // retry recovers most of the time but not all — we observed `Expected: 4
    // Received: 3` after four chained connections. So we retry up to MAX
    // times: each attempt re-scrolls both ports into view, re-reads their
    // bounding boxes (via fresh locators), and drives a fresh drag. This
    // makes the helper robust to layout drift between connections without
    // increasing the success-path timeout.
    const MAX_ATTEMPTS = 6;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await this.prepareCanvasForConnection();

      const sourcePort = nodes.nth(fromIndex).locator('.diagram-port.right').first();
      const targetPort = nodes.nth(toIndex).locator('.diagram-port.left').first();
      await sourcePort.scrollIntoViewIfNeeded();
      await targetPort.scrollIntoViewIfNeeded();
      // Safety net for the rare over-zoom (ports bigger than the canvas) —
      // normally a no-op now that we no longer call "Zoom to fit".
      await this.ensurePortsInView(sourcePort, targetPort);
      // Bring the specific pair into the reachable region: at native zoom a
      // wide chain's pair can sit off-screen or under the library drawer.
      await this.panPortsIntoView(sourcePort, targetPort);
      // "Zoom to fit" / "Zoom out" animate the canvas transform. connectPorts
      // reads each port's bounding box and immediately drags to it, so reading
      // mid-animation lands the mouse-down where the port *was* — on empty
      // canvas, which pans the diagram instead of grabbing the port. Wait for
      // both ports to stop moving before driving the drag.
      await this.waitForLocatorStable(sourcePort);
      await this.waitForLocatorStable(targetPort);
      await connectPorts(this.page, sourcePort, targetPort);
      try {
        await expect
          .poll(() => this.getEdgeCount(), { timeout: 8000 })
          .toBe(before + 1);
        return;
      } catch {
        if (attempt === MAX_ATTEMPTS - 1) {
          throw new Error(
            `connectNodesByIndex(${fromIndex} → ${toIndex}): edge count never advanced from ${before} after ${MAX_ATTEMPTS} attempts`
          );
        }
        // Brief settle so any in-flight Blazor re-render of the canvas
        // finishes before the next attempt re-reads port positions.
        await this.page.waitForTimeout(400);
      }
    }
  }

  /**
   * Number of attached connection wires currently rendered on the canvas.
   * A wire that is mid-drag (not yet attached) is excluded.
   */
  async getEdgeCount(): Promise<number> {
    return this.page.locator('.diagram-canvas svg g.diagram-link.attached').count();
  }

  // ─── QR-code preview / Demo flow ─────────────────────────────────────────────

  /**
   * Click the QR-code in the Testing panel. The anchor wraps an
   * `img[alt="QR Code"]` and routes to `/Templates/Demo/{id}` — Checkster's
   * runtime preview that renders the template as an interactive form.
   *
   * The QR code can be off-screen above the viewport when the canvas is
   * scrolled; we drive `dispatchEvent('click')` so the navigation fires
   * regardless of position.
   */
  async clickQrCode(): Promise<void> {
    const qrAnchor = this.page.locator('a:has(img[alt="QR Code"])').first();
    await qrAnchor.waitFor({ state: 'attached', timeout: 5000 });
    await qrAnchor.evaluate((el) => (el as HTMLAnchorElement).click());
    await this.page.waitForURL(/\/Templates\/Demo\//, { timeout: 15000 });
  }
}
