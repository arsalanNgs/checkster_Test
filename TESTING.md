# TESTING.md — Checkster Test Authoring Playbook

A field guide for writing reliable Playwright tests against the Checkster
UAT app (`https://uat.checkster.app/`). Read this before adding new specs;
it captures the locator patterns, Blazor/MudBlazor quirks, and self-healing
workarounds the existing suite already depends on. Every fix here is
load-bearing — removing one reliably re-introduces a flake.

For project structure, npm scripts, and how to run the suite, see
[CLAUDE.md](./CLAUDE.md). This file focuses on the **how** of writing tests
that don't flake.

---

## 1. Stack at a glance

- **Frontend**: Blazor WebAssembly + **MudBlazor** component library
- **Drag-and-drop**: SortableJS 1.15 with `forceFallback: true`,
  `supportPointer: true`, group `template-admin-widgets`
- **Diagram editor**: a custom Blazor diagram component on
  `#template-admin-diagram-canvas` (NOT the inner `.diagram-canvas` SVG)
- **Demo runtime**: a plain `<form method="post">` rendered on
  `/Templates/Demo/{id}` with a `<h3>Demo Checklist</h3>` heading and one
  outlined MudPaper per question

Anything in the editor uses dynamic Blazor-generated IDs (`mudinputw1k7t3jk`,
`popover-2d9a6279-…`) — **never key locators on these IDs**. They change
on every render.

---

## 2. Selector strategy

Order of preference (most stable → most brittle):

1. **Role + accessible name** — `getByRole('radio', { name: /^yes$/i })`,
   `getByRole('button', { name: /save/i })`
2. **Visible text** — `getByText('Demo Checklist')`,
   `.filter({ hasText: questionText })`
3. **Placeholder** — `input[placeholder="Start typing..."]`,
   `input[placeholder="Question text..."]`
4. **Stable structural class** — `.mud-paper-outlined` (question card),
   `.mud-list-item` (popover option), `.diagram-node` (editor node)
5. **Data attribute** — `[data-widget-type="YesNoCard"]` on widget headers
6. **Positional `.first()` / `.nth()`** — only on already-scoped containers
   (e.g. `configDrawer.locator('.mud-select').first()`); never globally

Forbidden:

- Generated MudBlazor IDs (`mudinputw1k7t3jk`, `chip-container-c5bf…`,
  `_bl_36ddbe64-…`)
- XPath into Blazor-managed DOM (the diff renderer rearranges nodes)
- CSS selectors that target inner `.diagram-canvas` SVG layers — drag
  events don't reliably bubble there; target the outer
  `#template-admin-diagram-canvas` instead

### Confirmed selector map

| Surface | Selector | Notes |
|---|---|---|
| Login email | `input.mud-input-slot` (first) | First input on /Account/Login |
| Login password | `input[type="password"]` | Type is unambiguous |
| Login button | `button.checkster-theme` | Project's CTA class |
| Logged-in indicator | `div.mud-avatar` or URL `/dashboard/home` | Either works |
| Templates editor canvas | `#template-admin-diagram-canvas` | The Sortable destination |
| Widget library item | `.drag-widget-header[data-widget-type="…"]` | See widget-type values below |
| Editor node | `.diagram-node` | `.first()` is the Start node |
| Editor node port (out) | `.diagram-port.right` | Yes/No has port-id="Yes" here |
| Editor node port (in) | `.diagram-port.left` | |
| Editor edge | `.diagram-canvas svg g.diagram-link.attached` | `.attached` excludes mid-drag wires |
| Config drawer | `aside.mud-drawer-pos-right.mud-drawer-temporary.mud-drawer--open` | Right-side drawer when a widget is being configured |
| Drawer Save button | `configDrawer.getByRole('button', { name: /save/i })` | |
| Drawer question text input | `input[placeholder="Question text..."]` | Question + YesNoCard + Multiline |
| Drawer Multiline section title | `input[placeholder="Section title..."]` | Multiline-only |
| Drawer Multiline form-line input | `input[placeholder="Question text"]` | Note: no `…` ellipsis |
| MudSelect popover option | `.mud-list:visible .mud-list-item` | Popover renders at page root |
| QR code anchor | `a:has(img[alt="QR Code"])` | Use `el.click()` via evaluate; can be off-screen |
| Demo heading | `getByRole('heading', { name: /Demo Checklist/i })` | |
| Demo question card | `form[method="post"] .mud-paper.mud-paper-outlined` | One per question |
| Demo text answer | card → `input[placeholder="Start typing..."]` | |
| Demo number answer | card → `input[placeholder="Enter a number..."]` | |
| Demo date readonly | card → `input[placeholder="Select a date..."]` | |
| Demo date open button | card → `button[aria-label="Open"]` | Opens MudPicker popover |
| Demo date day cell | `.mud-picker-popover-paper:visible button.mud-picker-calendar-day` | Filter by day number |
| Demo Yes/No radio | card → `getByRole('radio', { name: /^yes$/i })` | Or `^no$` |

### Widget `data-widget-type` values

Source attribute on the `.drag-widget-header` library items:

```
Question, YesNoCard, Multiline, Signature,
Heading, Image, RichText, Resource, Notification
```

Note: it is `YesNoCard`, **not** `YesNo`.

---

## 3. Blazor / MudBlazor quirks

### 3.1 `@bind-Value` commits on `change`, not `input`

`fill()` triggers `input` events — but Blazor only writes the bound model
on `change` (which fires on blur). If you fill and immediately click Save,
the model still has the old value and the save persists empty data.

**Symptom**: a YesNoCard saves successfully but the demo renders `1. *`
with no question text. Or a Multiline saves with an empty section title.

**Fix**: dispatch `change` + `blur` after every `fill` on a Blazor-bound
input.

```ts
await field.fill(text);
await field.evaluate((el) => {
  el.dispatchEvent(new Event('change', { bubbles: true }));
  (el as HTMLInputElement).blur();
});
```

The Question widget got away with this incidentally because clicking the
"Select Response type" dropdown right after `fill` blurred the input. Yes/
No has no follow-up control, which is why it surfaced the bug.

### 3.2 MudNumericField rejects `fill`

The MudNumericField parser sees Playwright's `fill` (one `input` event with
the full value) before its converter has a chance to run, and renders "Not
a valid number" with an empty value.

**Fix**: type character-by-character with `pressSequentially` so each
keystroke fires a clean `keydown` + `input` pair the parser handles.

```ts
await input.click();
await input.press('ControlOrMeta+a');
await input.press('Delete');
await input.pressSequentially(String(value), { delay: 30 });
await input.evaluate((el) => (el as HTMLInputElement).blur());
```

Locale also matters — prefer integer values in tests until the locale
strategy is settled.

### 3.3 WASM hydration is slow on first load

Blazor renders the DOM as soon as the server sends down the WASM bundle
*before* the .NET runtime finishes booting and wiring JS interop. So an
element can be visible (`waitFor({ state: 'visible' })` succeeds) while
the C# event handler isn't bound yet — clicks fire and silently no-op.

This affects:

- **First drop after `addTemplate`** — `Sortable.get(canvas).options.onAdd`
  is a function but invoking it doesn't open the drawer; the C# handler
  isn't yet bound. `dragWidget` self-heals by re-dropping up to 3 times,
  watching the drawer for a 3.5 s window after each drop.
- **Login redirect** — the URL flips to `/dashboard/home` before the
  dashboard component finishes mounting. Wait for both the URL and
  `networkidle` before asserting on dashboard content.
- **Demo route** — `clickQrCode` returns when the URL changes, but the
  demo component takes another second or two to render. `DemoPage.
  waitForReady` waits for `Demo Checklist` heading + first question card +
  `networkidle` before any fill.

### 3.4 Never delete Blazor-managed DOM nodes

Doing so emits `error applying batch N — Cannot read properties of null
(reading 'removeChild')` and severs the SignalR connection for the rest
of the session. Close drawers/modals through their UI controls, never by
removing `.mud-overlay` etc. from the DOM.

### 3.5 MudPopover teardown is async

After clicking a MudSelect option, the popover doesn't disappear
synchronously. A subsequent Save click that races the teardown can land
before the bound value has been committed and the drawer stays open.

`selectResponseType` waits for `.mud-list:visible .mud-list-item` to go
hidden (with a `.catch(() => {})` fallback) before returning.

### 3.6 MudSelect click-toggles, sometimes asymmetrically

A MudSelect's wrapper toggles the popover on click. If the previous
interaction is mid-render, the click can land while the popover is fading
in and immediately re-toggle it closed.

**`selectResponseType` strategy** (in TemplatesPage.ts):

1. Click the wrapper (the canonical interaction)
2. If the option list doesn't appear within 2.5 s, press Escape to clear
   any half-open state, focus the input, press `ArrowDown` (MudSelect's
   keyboard handler is independent of the click toggle)
3. Final fallback: re-click after the `.mud-popover-open` layer has
   fully torn down

Three attempts, then throw with a descriptive error.

---

## 4. Templates editor specifics

### 4.1 Viewport must be ≥ 1600×900

At 1280px the right-side config drawer plus its `mud-overlay-scrim`
overlap the canvas and block all drops. `TemplatesPage.ensureWideViewport`
sets 1920×1080 automatically when needed; call it (or set viewport in the
spec) before any drag.

### 4.2 SortableJS forceFallback drag

Playwright's `locator.dragTo` fires HTML5 dragstart/drop events plus a
single mousemove. SortableJS in fallback mode listens for `pointerdown` /
`pointermove` / `pointerup` and needs to cross `touchStartThreshold: 1`
before the drag registers — a single mousemove never trips it.

There's a `src/utils/sortableDrag.ts` helper that drives `page.mouse`
step-by-step, but **`TemplatesPage.dragWidget` no longer uses it**. We
hit the destination Sortable's `onAdd` handler directly via
`page.evaluate`:

```js
const inst = window.Sortable.get(container);
inst.options.onAdd({ item: fakeItem, originalEvent: { clientX, clientY } });
```

Why direct invocation rather than a real drag:

- Pointer events on the inner `.diagram-canvas` SVG don't reliably bubble
  to the Sortable owner element above it
- The canvas often extends below the viewport, putting drop coordinates
  off-screen for some chained tests
- SortableJS's hit-test tolerances are tight; small layout shifts mid-
  drag cause silent failures with no error

**Two preconditions before invoking `onAdd`** — `dragWidget` waits for both:

1. `Sortable.get(canvas)` returns an instance with a wired `onAdd` handler
   (Blazor's `OnAfterRenderAsync` JS-interop registers this)
2. The drawer actually appears within 3.5 s after invocation; if not, redrop

### 4.3 Drop coordinates matter

`dragWidget` spreads successive drops along a single horizontal row at
`y ≈ canvas.y + 80`. Stacked or grid-wrapped layouts make later
`connectNodesByIndex` calls fail because the diagram engine's port
hit-test gets confused by long diagonal drags that cross over intermediate
nodes' bounding boxes. Don't override `dropAt` unless you want to
hand-tune layout.

### 4.4 Drop ≠ commit

A successful drop opens the widget's config drawer; it does not add a
`.diagram-node` until the user clicks Save. So:

- `dragWidget` is asserted via `expectConfigDrawerOpen(label)`,
  **never** via node count
- `addAndSaveQuestionWidget` / `addAndSaveMultilineWidget` poll
  `.diagram-node` count for `before + 1` only after `saveConfigDrawer`

### 4.5 Connection drags are layout-sensitive

`connectNodesByIndex` retries up to 4 times with re-scroll between
attempts. A port can shift mid-drag if a previous drop's render is still
settling, an `expect.poll` triggers a canvas re-render, or the canvas
grows past the viewport. Each attempt re-reads bounding boxes from
fresh locators.

### 4.6 Yes/No port semantics

A YesNo widget has three output ports:

- `.diagram-port.right` with `data-port-id="Yes"` — Yes branch (chain forward)
- `.diagram-port.bottomright` with `data-port-id="No"` — No branch
- `.diagram-port.left` — input

`connectNodesByIndex` always uses `.diagram-port.right`, so the chain
follows the **Yes** branch only. To wire the No branch, use a custom
helper that targets `.diagram-port.bottomright`. **The demo runtime only
walks the right-port chain by default** — see §5.

### 4.7 QR code can be off-screen

The QR anchor in the Testing panel can sit above the visible canvas.
`clickQrCode` uses `el.click()` via `evaluate` so the navigation fires
regardless of position, then waits for the `/Templates/Demo/` URL.

---

## 5. Demo page contract

`/Templates/Demo/{id}` renders the published template as an interactive
form. The DOM was scouted on UAT (the now-deleted `_scout-demo.spec.ts`)
and `DemoPage` encodes the contract.

### 5.1 Page structure

```html
<h3 class="mud-typography mud-typography-h3">Demo Checklist</h3>
<div class="mud-chip">{templateName}</div>
<div class="mud-chip">Version 1</div>
<form method="post">
  <div class="mud-paper mud-paper-outlined pa-2 mb-3"> <!-- question 1 -->
    <p><span><b>1. </b></span>{questionText}<span> *</span> <!-- * if required -->
    <!-- response control(s) -->
  </div>
  <div class="mud-paper mud-paper-outlined pa-2 mb-3"> ... <!-- question 2 -->
  ...
</form>
```

### 5.2 Per-widget controls

| Widget | Control |
|---|---|
| Question / Text | `input[placeholder="Start typing..."]` |
| Question / Number | `input[placeholder="Enter a number..."]` (role spinbutton) |
| Question / Date | `input[placeholder="Select a date..."]` (readonly) + `button[aria-label="Open"]` |
| YesNo | `<div role="radiogroup">` with two `<label class="mud-radio">` + `<span>Yes\|No</span>` |
| Multiline | Renders the section title as the prompt with one row per form-line (each row: prompt + control matching its line type — checkbox/text/etc.) |

`DemoPage` provides one helper per widget kind: `fillTextAnswer`,
`fillNumberAnswer`, `pickDate`, `answerYesNo`, plus `expectQuestionVisible`
and `questionCard` for non-input verification.

### 5.3 Runtime branching rules

**Critical for chain design** — get this wrong and the demo silently won't
render the questions you authored:

1. The runtime walks the **right-port chain** from Start by default.
   YesNo's right port is the Yes branch — answering No on a YN whose No
   port has nothing wired to it ends the chain there.
2. The runtime declines to render Question/Text questions immediately
   after a Multiline whose form-lines haven't been interacted with. The
   Multiline → Number/Date/YesNo transitions DO render — only the
   Multiline → Question/Text combination is affected.
3. When the chain has no follow-up for a YN's Yes-port (e.g. the chain
   ended at the YN), the YN renders normally but nothing after it.

In daily-life specs, trailing fills that may hit rule #2 are tagged
`optional: true` in the `DemoFill` list so the helper skips them silently
when not present.

---

## 6. Authentication

### 6.1 Login flow flake

Original code used `loginButton.click()` (waits for navigation in the
suite's 15 s actionTimeout) followed by `waitForLoadState('networkidle',
{ timeout: 30000 })`. Blazor WASM's post-login render — form POST → 302
→ WASM hydration → dashboard mount — occasionally exceeds 15 s on a cold
cache.

**Wrong fix** (causes worse flakes): race click + networkidle. On the
login page the network can already be idle *before* the form POST, so
`networkidle` resolves immediately and the helper returns while still on
`/Account/Login`. The next call hits a logged-out page.

**Right fix** (current `clickLoginButton` in LoginPage.ts):

```ts
await Promise.all([
  this.page.waitForURL(/\/dashboard\/home/, { timeout: 60000 }),
  this.loginButton.click({ noWaitAfter: true }),
]);
await this.page
  .waitForLoadState('networkidle', { timeout: 30000 })
  .catch(() => {});
```

Subscribe to the URL match *before* the click, opt out of the click
auto-wait with `noWaitAfter`, then settle on networkidle so subsequent
assertions see a fully-rendered dashboard.

### 6.2 Fixture pattern

```ts
templatesPage: async ({ page, loginPage }, use) => {
  if (!(await loginPage.isLoggedIn())) {
    await loginPage.login(validUser);
  }
  const templatesPage = new TemplatesPage(page);
  await templatesPage.ensureWideViewport();
  await use(templatesPage);
}
```

`isLoggedIn` checks the URL contains `/dashboard/home`. The `loginPage`
fixture itself navigates to `/Account/Login` first, so on cold start
`isLoggedIn` returns false and `login` runs.

---

## 7. Common flakes — symptom → root cause → fix

| Symptom | Root cause | Fix |
|---|---|---|
| `SortableJS instance / onAdd not found on diagram-container` | Blazor canvas DOM exists before `OnAfterRenderAsync` JS-interop attaches Sortable | `dragWidget` polls `Sortable.get(canvas).options.onAdd` for up to 15 s |
| `dragWidget` succeeds but config drawer never opens (drawer `toBeVisible` times out) | Sortable handler is wired but C# render hasn't bound the drop event yet (first drop after `addTemplate`) | `dragWidget` redrops up to 3× watching for the drawer |
| YesNoCard saves but demo renders `1. *` with no question text | `@bind-Value` commits on `change`/blur, not `input`; `fill` only fires `input` | `fillQuestionText` dispatches `change` + `blur` after `fill` |
| Number widget shows "Not a valid number" with empty field after `fillNumberAnswer` | MudNumericField parser rejects Playwright's `fill` (single `input` event) | Use `pressSequentially` (char-by-char typing) |
| `selectResponseType` times out waiting for option list | MudSelect wrapper click toggled the popover closed mid-fade | Multi-attempt open: click → if no popover, Escape + focus + ArrowDown → if still nothing, retry click after `.mud-popover-open` clears |
| Edge count off by one after chained connections | Single retry in `connectNodesByIndex` insufficient when canvas re-renders mid-drag | Up to 4 attempts with re-scroll + 250 ms settle |
| Login `click: Timeout 15000ms exceeded - waiting for scheduled navigations` | `actionTimeout` (15 s) too tight for cold-cache Blazor WASM hydration | `clickLoginButton` uses `waitForURL` subscribed before click + `noWaitAfter: true` |
| Test fails with login form visible despite `templatesPage` fixture | Earlier `clickLoginButton` resolved on `networkidle` before navigation actually fired | Use `Promise.all([waitForURL, click])` — never race against `networkidle` for navigation |
| Demo `getByText('My question')` not found despite the question being authored | YN choice ended the chain on a No-branch; or the question is a Question/Text after a Multiline that hasn't been interacted with | Wire chains through the Yes (right) port; tag trailing post-Multiline questions `optional: true` |
| Demo question card filter matches multiple cards | `hasText` is loose — substring questions match each other | Use exact strings or unique question text per card; daily-life specs already use unique prompts per template |
| `error applying batch N — Cannot read properties of null (reading 'removeChild')` | Test removed a Blazor-managed DOM node directly | Always close drawers/modals through their UI controls (Cancel/Close buttons), never via JS removal |

---

## 8. Authoring a new spec — checklist

When adding a daily-life-style end-to-end spec:

1. **Use the existing fixture import**:
   ```ts
   import { test, expect } from '../../../../src/fixtures/fixtures';
   ```
   Specs that exercise the demo destructure all three fixtures:
   ```ts
   async ({ page, templatesPage, demoPage }, testInfo) => { ... }
   ```
2. **Bump the suite timeout** if the test will commit > 4 widgets:
   ```ts
   test.describe.configure({ timeout: 120_000 });
   ```
3. **Pre-flight `beforeEach`**: navigate to `/templates`:
   ```ts
   test.beforeEach(async ({ templatesPage }) => {
     await templatesPage.goto();
   });
   ```
4. **Author** with `addAndSaveQuestionWidget`, `addAndSaveMultilineWidget`,
   and `surfaceCheckWidget` (a local helper in daily-life-scenarios.spec.ts
   for statics). Don't roll your own drag — use the helpers.
5. **Wire** with `connectNodesByIndex(i, i + 1)` in chain order.
   Indices: 0 = Start node, 1 = first authored widget, …
6. **Assert edge count** after wiring, polling for `beforeEdges + N`.
7. **Capture an editor screenshot** (helps when debugging). Name
   `TC-<AREA>-<NNN>-editor`.
8. **Verify the demo** via `openQrAndFillDemo(templatesPage, demoPage,
   templateName, [...fills])`. Tag trailing post-Multiline Question/Text
   fills `optional: true`.
9. **Capture a demo screenshot**. Name `TC-<AREA>-<NNN>-demo`.
10. **Tag** with `allure.epic`, `allure.feature`, `allure.story`,
    `allure.severity`. Test IDs follow `TC-<AREA>-<NNN>`.

### Skeleton

```ts
test('TC-XXX-NNN: short title', async ({ page, templatesPage, demoPage }, testInfo) => {
  await allure.story('...');
  await allure.severity('critical');

  const templateName = `MCP-XXX-${Date.now()}`;
  const q1 = 'First question text — keep unique per template';
  const q2 = 'Second question text';

  await templatesPage.addTemplate(templateName, '...');

  await templatesPage.addAndSaveQuestionWidget('Question', q1, 'Text');
  await templatesPage.addAndSaveQuestionWidget('YesNoCard', q2);

  const beforeEdges = await templatesPage.getEdgeCount();
  await templatesPage.connectNodesByIndex(0, 1);
  await templatesPage.connectNodesByIndex(1, 2);
  await expect.poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
    .toBe(beforeEdges + 2);

  await openQrAndFillDemo(templatesPage, demoPage, templateName, [
    { kind: 'text', question: q1, value: 'an answer' },
    { kind: 'yesno', question: q2, choice: 'Yes' },
  ]);
});
```

---

## 9. Suite-wide settings

From `playwright.config.ts`:

- `fullyParallel: false`
- `workers: 1` locally, `2` in CI
- `retries: 1` locally, `2` in CI
- On failure: screenshot always; trace + video on first retry
- `actionTimeout: 15s` — note the login flake §6.1 above when the
  navigation needs longer
- `navigationTimeout: 60s`
- `ignoreHTTPSErrors: true`

**Don't crank parallelism without confirming the UAT backend tolerates it.**
The current daily-life suite of 6 specs takes ~7 min serially on a healthy
backend.

---

## 10. Running and debugging

```bash
# Single test by name
npx playwright test -g "TC-TPL-DAILY-001"

# One file
npx playwright test tests/manage/templates/Templates/daily-life-scenarios.spec.ts

# Single project (default is all three browsers)
npx playwright test --project=chromium

# Headed + slow
npx playwright test --headed --workers=1

# Inspector
npm run test:debug

# Reports
npm run allure:serve              # Allure
npx playwright show-report        # Built-in HTML report
```

When a test flakes:

1. **Read the error-context.md** in `test-results/<test-folder>/` first —
   it has the page snapshot at failure, often the smoking gun
2. **Open the trace** (`npx playwright show-trace test-results/.../trace.zip`)
   to step through actions
3. **Check the video** if the flake is timing-related
4. **Search this file** for the symptom — most known flakes are documented
   in §7 with the actual fix already in place

If you find a *new* flake category, add a row to §7 and document the fix
inline in the page object with a `// Why:` comment block.

---

## 11. Page Object inventory

| File | Purpose |
|---|---|
| `src/pages/BasePage.ts` | Abstract base — `navigate`, `waitForPageLoad`, `takeScreenshot` |
| `src/pages/LoginPage.ts` | Authentication; `clickLoginButton` is the rough edge |
| `src/pages/TemplatesPage.ts` | Templates editor — `addTemplate`, `dragWidget`, `addAndSaveQuestionWidget`, `addAndSaveMultilineWidget`, `selectResponseType`, `connectNodesByIndex`, `clickQrCode` |
| `src/pages/DemoPage.ts` | `/Templates/Demo/{id}` runtime preview — `waitForReady`, `fillTextAnswer`, `fillNumberAnswer`, `pickDate`, `answerYesNo`, `expectQuestionVisible` |
| `src/pages/BuilderPage.ts` | Older Builder routes — selectors are best-effort, not validated |
| `src/utils/sortableDrag.ts` | Mouse-driven SortableJS drag (no longer used by `TemplatesPage`; kept for any future drag scenario where direct `onAdd` invocation isn't possible) |
| `src/utils/connectNodes.ts` | `connectPorts` — pointer-step drag between two `.diagram-port` elements |
| `src/fixtures/fixtures.ts` | Custom Playwright fixtures: `loginPage`, `templatesPage`, `demoPage`, `builderPage` |
| `src/data/users.ts` | `validUser` + invalid variants from `envConfig` |

When adding a new page object, register it in `fixtures.ts` so specs
can destructure it. Do **not** auto-navigate from the fixture unless the
fixture is named after the page (the way `loginPage` is); see
`templatesPage` and `demoPage` for the pattern of "instantiate but don't
navigate."

---

## 12. Don'ts

- ❌ Don't use `locator.dragTo()` against the SortableJS canvas — use
  `dragWidget` (which invokes `onAdd` directly)
- ❌ Don't `fill` a MudNumericField — use `pressSequentially`
- ❌ Don't `fill` a Blazor input and immediately Save — dispatch
  `change` + `blur` first
- ❌ Don't race click + `networkidle` for navigation — subscribe to the
  expected URL with `Promise.all` instead
- ❌ Don't remove Blazor-managed DOM nodes from a test
- ❌ Don't key locators on MudBlazor-generated IDs
- ❌ Don't crank Playwright `workers` beyond 2 without backend confirmation
- ❌ Don't `.first()` against an unscoped locator that has duplicates
  elsewhere on the page (e.g. `.mud-select` matches three controls in the
  Question drawer — scope to `configDrawer` first)
