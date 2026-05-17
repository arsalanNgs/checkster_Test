# Templates module — handover

What you need to write or extend tests against the Checkster Templates module
(`/templates` and `/Templates/Edit/{id}`). Every fact below was confirmed live
against the UAT app via the Claude (Playwright MCP) browser.

---

## 1. Module map

| Surface | URL | Role |
|---|---|---|
| List | `/templates` | Search, paginated table of templates, "+" to create. |
| Editor | `/Templates/Edit/{id}` | Authoring canvas + widget library + config drawer. |
| Library | `/templates/library` | Template marketplace (link, not exercised by current tests). |
| Demo / runtime | `/Templates/Demo/{id}` | What the QR code opens — renders the template as an interactive form. This is how you "run" the flow you authored. |

Page title goes from `Templates` → `Edit Template` after the editor finishes hydrating — useful as a hydration check.

---

## 2. Authoring flow

```
/templates
   ↓ click the "+" header button
Add Template dialog        ← Name (required) + Description, Save / Cancel
   ↓ Save
/Templates/Edit/{id}       ← editor (canvas + widget library + config drawer)
   ↓ drag a widget onto the canvas
config drawer opens        ← right-side aside, fill widget config, Save / Cancel
   ↓ Save
.diagram-node renders      ← the widget is now on the canvas as a node
   ↓ drag from source node's right port to target node's left port
g.diagram-link.attached    ← persisted wire between nodes
   ↓ click QR code in Testing panel
/Templates/Demo/{id}       ← runtime preview — answer questions, follow flow
```

Key invariants:

- **A dropped widget does not become a node until you Save the config drawer.** Cancel leaves node count unchanged.
- **The config drawer is rendered in both states** (`mud-drawer--closed` initially with placeholder content, `mud-drawer--open` after a drop). Don't assert on element existence — assert on the `--open` class.
- **Connections require `g.diagram-link.attached`.** A wire mid-drag has different classes; it only counts after the pointerup hit-tests onto a real port.
- **The Demo page uses a fresh route, not a modal.** Navigation is real; you can `waitForURL(/\/Templates\/Demo\//)`.

---

## 3. Reliable locator catalogue

MudBlazor IDs are dynamic — never select by `id`. Use these.

### List page

| What | Locator |
|---|---|
| "+" Add Template button | `button:has(svg path[d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"])` |
| Library link | `a[href="/templates/library"]` |
| Search box | `getByRole('textbox', { name: /search/i })` |
| Row by name | `getByRole('row', { name: /Your Template Name/i })` |
| Per-row actions cell | `tr:has-text("Name") td:last-child` (Edit pencil, Delete, More dots) |

### Add Template dialog

| What | Locator |
|---|---|
| Dialog | `.mud-dialog:has-text("Add Template")` |
| Heading | `getByRole('heading', { name: /Add Template/i })` |
| Name field | `getByRole('textbox', { name: /name/i })` (matches "Name*") |
| Description field | `getByRole('textbox', { name: /description/i })` |
| Save | `getByRole('button', { name: /^save$/i })` — **disabled while Name is empty** |
| Cancel | `getByRole('button', { name: /cancel/i })` |

### Editor

| What | Locator |
|---|---|
| Canvas | `.diagram-canvas` |
| Widget library container | `.widget-library-sortable` |
| Widget source (per type) | `.drag-widget-header[data-widget-type="<TYPE>"]` |
| Widget node on canvas | `.diagram-node` |
| Source port (output) | `<node>.locator('.diagram-port.right')` |
| Target port (input) | `<node>.locator('.diagram-port.left')` |
| Persisted edge / connection | `.diagram-canvas svg g.diagram-link.attached` |
| QR-code preview anchor | `a:has(img[alt="QR Code"])` |

`data-widget-type` values (exact strings expected by the C# entry point `OnSidebarWidgetDropped`):

```
Question, YesNoCard, Multiline, Signature,
Heading, Image, RichText, Resource,
Notification
```

Note `YesNoCard` (not `YesNo`) and `RichText` (the library label says "Text").

### Config drawer (right-side, when open)

| What | Locator |
|---|---|
| Drawer (open) | `aside.mud-drawer-pos-right.mud-drawer-temporary.mud-drawer--open` |
| Drawer title | `.config-drawer-title` (also `strong` in the header) |
| Question text input (Yes/No, Question, Multiline) | `input[placeholder="Question text..."]` |
| `Is required` checkbox | `getByRole('checkbox', { name: /is required/i })` |
| `Can upload file` checkbox | `getByRole('checkbox', { name: /can upload file/i })` |
| Save | `<drawer>.getByRole('button', { name: /^save$/i })` |
| Cancel | `<drawer>.getByRole('button', { name: /cancel/i })` |

### Demo / runtime page (`/Templates/Demo/{id}`)

| What | Locator |
|---|---|
| Page heading | `page.locator('h3').first()` (shows template name, not static 'Demo Checklist') |
| Template name | `getByText(<your template name>)` |
| Question prompt | `getByText(<your question text>)` |
| Yes radio | `getByRole('radio', { name: /^yes$/i })` |
| No radio | `getByRole('radio', { name: /^no$/i })` |

Radios on the Demo page have a generated GUID `name` and no `aria-label` or `value`, but their accessible name is correctly derived from the visible label sibling — `getByRole('radio', { name: /yes/i })` works.

---

## 4. Drag-and-drop — why the obvious thing fails

Two distinct drag interactions exist in the editor, and **neither works with `locator.dragTo()`**.

### 4.1 Library widget → canvas (SortableJS)

The widget library is wired with **SortableJS 1.15** with `forceFallback: true`, `supportPointer: true`, `touchStartThreshold: 1`. In fallback mode SortableJS:

- ignores HTML5 `dragstart` / `drop` events,
- listens to `pointerdown` / `mousedown` on the source,
- listens to `pointermove` / `mousemove` on `document`,
- requires the threshold (1px) to be crossed before it accepts the drag,
- requires multiple intermediate moves so its hit-test can settle on the destination.

Playwright's `locator.dragTo()` fires HTML5 dragstart/drop plus a single mousemove. SortableJS in fallback mode never sees the threshold cross, so the drag never starts. **No drop, no `OnSidebarWidgetDropped` call, no drawer.**

The fix is in `src/utils/sortableDrag.ts`:

```ts
await page.mouse.move(sx, sy);
await page.mouse.down();
await page.mouse.move(sx + 5, sy + 5, { steps: 5 }); // cross threshold
await page.mouse.move(targetX, targetY, { steps: 25 }); // continuous arc
await page.mouse.move(targetX + 1, targetY + 1, { steps: 3 }); // settle
await page.mouse.up();
```

Use it via `TemplatesPage.dragWidget(type, dropAt?)`.

### 4.2 Node port → node port (canvas wire)

Connecting two nodes is **a separate drag** with its own handlers, but it has the same shape: pointer/mouse events on the source port, continuous moves to the target port, release. `dragTo()` doesn't work here either.

The helper is `src/utils/connectNodes.ts`:

```ts
await connectPorts(
  page,
  node0.locator('.diagram-port.right'), // source = output
  node1.locator('.diagram-port.left'),  // target = input
);
```

A successful drop renders `g.diagram-link.attached` inside `.diagram-canvas svg`. Use `TemplatesPage.getEdgeCount()` to assert.

### 4.3 Watch out for these

- **Viewport must be ≥ 1600×900.** At 1280px the right-side drawer + an associated `mud-overlay-scrim` overlap the canvas and block all drops. `TemplatesPage.ensureWideViewport()` sets 1920×1080.
- **Never delete Blazor-managed DOM nodes.** Removing `.mud-overlay` or `.diagram-node` directly causes "error applying batch N — Cannot read properties of null (reading 'removeChild')" and severs the SignalR connection for the rest of the session. Close drawers/modals through their UI controls.
- **Wait for hydration on first navigation.** Blazor WASM is slow to wire up; wait for `.diagram-canvas` and `.widget-library-sortable` to be visible (10–20s timeouts are realistic) before attempting any drag.

### 4.4 Debugging a failing drop

Wrap the Blazor JS-interop bridge to log every C# call in the console — invaluable for confirming the drop reached the backend:

```js
const Proto = window.DotNet.DotNetObject.prototype;
const orig = Proto.invokeMethodAsync;
Proto.invokeMethodAsync = function (...args) {
  try { console.log('[interop]', JSON.stringify(args).slice(0, 220)); } catch {}
  return orig.apply(this, args);
};
```

A successful library drop emits a line like:
```
[interop] ["OnSidebarWidgetDropped","YesNoCard",1075.8,746.2]
```

If you see all the `pointermove` events flowing but no `OnSidebarWidgetDropped`, your drop coordinates are off the canvas / over a blocking overlay (see viewport rule).

---

## 5. Saving a widget — Blazor-bound inputs

`input.fill()` sets the DOM value but Blazor's `@bind` only commits on the input's `change` event. When operating via the MCP browser's `evaluate` you must dispatch both events:

```js
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
setter.call(input, 'My question text');
input.dispatchEvent(new Event('input', { bubbles: true }));
input.dispatchEvent(new Event('change', { bubbles: true }));
```

In a real Playwright test, `locator.fill(...)` triggers both `input` and `change`, so the page-object methods (`fillQuestionText`, `addAndSaveQuestionWidget`) work without this dance.

After clicking Save in the drawer:

1. Drawer transitions to `mud-drawer--closed` — wait for hidden.
2. A new `.diagram-node` appears. Use `expect.poll(() => getNodeCount())` — Blazor's diff render can lag the network reply by a beat.

---

## 6. Files

```
src/pages/TemplatesPage.ts        Page object for /templates and the editor
src/utils/sortableDrag.ts         Library → canvas drag (SortableJS fallback)
src/utils/connectNodes.ts         Port → port wire drag
src/fixtures/fixtures.ts          `templatesPage` fixture (logs in, sets viewport)
tests/manage/templates/Templates/
  ├── daily-life-scenarios.spec.ts    Realistic multi-widget templates
  │                                   (vehicle, restaurant, cleaning, health,
  │                                   construction, awareness) → QR demo
  ├── template-flows.spec.ts          Multi-widget edge cases (cancel-only,
  │                                   long-text persistence, stress drops)
  └── template-end-to-end.spec.ts     Full author → connect → QR happy path
                                       and Add Template dialog gate
```

---

## 7. Quick-start: writing a new test

```ts
import { test, expect } from '../../src/fixtures/fixtures';

test('drop and run a Yes/No', async ({ page, templatesPage }) => {
  await templatesPage.goto();
  const id = await templatesPage.addTemplate('My Test', 'optional desc');

  await templatesPage.addAndSaveQuestionWidget('YesNoCard', 'Did it work?');
  await templatesPage.connectNodesByIndex(0, 1);
  expect(await templatesPage.getEdgeCount()).toBe(1);

  await templatesPage.clickQrCode();
  await expect(page).toHaveURL(/\/Templates\/Demo\//);
  await page.getByRole('radio', { name: /^yes$/i }).click();
});
```

That covers the canonical flow — list → add → drag → save → connect → preview → answer.

---

## 8. Test-execution ground rule

Tests for this project are validated through the **Claude (Playwright MCP) browser** in **headed** mode, never via `npx playwright test` against chromium/firefox/webkit. The MCP browser is the only permitted execution surface for this codebase. Spec files are written as the persistent artifact, but every selector and timing in them should be confirmed live via MCP first.
