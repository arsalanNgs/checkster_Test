# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Playwright + TypeScript end-to-end test suite for the Checkster UAT environment (`https://uat.checkster.app/`). The application under test is a Blazor WebAssembly app built with the **MudBlazor** component library — selectors and waits are tuned for that.

## Common commands

```bash
npm test                    # Run full Playwright suite (chromium + firefox + webkit)
npm run test:headed         # Same, with browsers visible
npm run test:debug          # Playwright Inspector
npm run test:auth           # Run only tests/auth/

# Run a single file or test by name
npx playwright test tests/auth/login.spec.ts
npx playwright test -g "TC-LOGIN-001"

# Run against a single project
npx playwright test --project=chromium

# Reports
npm run allure:serve        # Generate + serve Allure report from allure-results/
npm run test:report         # Run tests, generate Allure, open it
npx playwright show-report  # Open the HTML report from playwright-report/
npm run clean               # Remove allure-results, allure-report, test-results
```

There is no separate lint/typecheck script — TS is type-checked transitively when Playwright compiles the specs.

## Environment

`.env` is required (see `.env.example`). `src/utils/envConfig.ts` validates required vars **at load time** and throws with a clear message — tests fail fast at startup, not mid-run, if anything is missing. Required: `BASE_URL`, `USER_EMAIL`, `USER_PASSWORD`. Optional with defaults: `HEADLESS`, `DEFAULT_TIMEOUT`, `NAVIGATION_TIMEOUT`.

## Architecture

**Page Object Model with custom Playwright fixtures.** A typical test reads:

```ts
import { test, expect } from '../../src/fixtures/fixtures';
test('...', async ({ loginPage }) => { ... });
```

The flow:

1. `playwright.config.ts` reads `envConfig` to set `baseURL`, timeouts, and headless mode. It registers three browser projects (chromium/firefox/webkit) and a dual reporter: `list` + `html` + `allure-playwright`.
2. `src/fixtures/fixtures.ts` extends Playwright's `test` with page-object fixtures (`loginPage`, `builderPage`). The `loginPage` fixture **auto-navigates to the login screen** before each test; `builderPage` does not auto-navigate. New page objects should be added here.
3. `src/pages/BasePage.ts` is the abstract base for all page objects — wraps `goto`, waits, screenshots, URL/title assertions.
4. `src/pages/*.ts` are concrete page objects. Selectors are MudBlazor-aware (`.mud-input-slot`, `.mud-dialog`, `.mud-alert`, etc.) because IDs in Blazor are dynamic. See header comments in `LoginPage.ts` for the confirmed selector map.
5. `src/data/users.ts` centralizes credentials and negative-test variants, sourced from `envConfig`. Spec files import these — never hardcode credentials.
6. Specs live in `tests/<feature>/*.spec.ts`. They use Allure metadata (`allure.epic`, `allure.feature`, `allure.story`, `allure.severity`, `allure.step`) and attach screenshots to `testInfo` for the report. Test IDs follow `TC-<AREA>-NNN`.

`tsconfig.json` defines path aliases (`@pages/*`, `@fixtures/*`, `@utils/*`, `@data/*`) but existing code uses relative imports — match the surrounding file.

## Suite-wide test settings

In `playwright.config.ts`: `fullyParallel: false`, `workers: 1` locally (2 in CI), `retries: 1` locally (2 in CI). On failure: screenshot always; trace + video on first retry. `actionTimeout: 15s`, `navigationTimeout: 60s`, `ignoreHTTPSErrors: true`. Don't crank parallelism without confirming the UAT backend tolerates it.

## Working with MudBlazor / Blazor WASM

- IDs are generated per-render — prefer class-based or role-based selectors, or positional (`first()`, `nth()`) on stable containers like `.mud-input-slot`.
- Blazor WASM hydration is slow on first load; `LoginPage.goto()` waits up to 20s for the email input to be visible. Apply the same pattern in new page objects.
- After form submission, wait for `networkidle` (see `clickLoginButton`) before asserting — Blazor often updates the DOM after the network call settles.
- **Never delete Blazor-managed DOM nodes from a test.** Doing so causes "error applying batch N — Cannot read properties of null (reading 'removeChild')" and severs the SignalR connection for the rest of the session. Close drawers/modals through their UI controls, not by removing `.mud-overlay` elements.

## Templates editor — drag-and-drop

The Templates editor (`/Templates/Edit/{id}`) uses **SortableJS 1.15** with `forceFallback: true`, `supportPointer: true`, group `template-admin-widgets`. Playwright's `locator.dragTo()` does **not** work — it dispatches HTML5 dragstart/drop events, but SortableJS in fallback mode listens to `mousedown` / `mousemove` / `mouseup` and needs multiple intermediate moves to trip its threshold. Use `src/utils/sortableDrag.ts`, which drives `page.mouse` step-by-step.

Other editor quirks the test suite has to work around:
- **Viewport must be ≥ 1600×900** (use 1920×1080). At 1280px the right-side config drawer + an associated `mud-overlay-scrim` overlap the canvas and block all drops. `TemplatesPage.ensureWideViewport()` sets this automatically.
- **A successful drop opens the widget's config drawer; it does not add a `.diagram-node` until the user clicks Save.** Tests assert on `TemplatesPage.expectConfigDrawerOpen(label)`, not on node count.
- **The C# entry point is `OnSidebarWidgetDropped(widgetType, clientX, clientY)`** invoked from the destination Sortable's `onAdd` callback. To debug a failing drop, wrap `window.DotNet.DotNetObject.prototype.invokeMethodAsync` to log calls/results.
- **Widget `data-widget-type` values** (source attribute on `.drag-widget-header`): `Question`, `YesNoCard`, `Multiline`, `Signature`, `Heading`, `Image`, `RichText`, `Resource`, `Notification`. Note `YesNoCard` (not `YesNo`).

## Test layout

- `tests/auth/` — login flows (implemented).
- `tests/templates/` — drag-and-drop flows via `TemplatesPage` (implemented).
- `tests/manage/` — empty placeholder.
- `src/pages/BuilderPage.ts` exists but the corresponding specs are not yet written; selectors there are best-effort and may need to be reconfirmed against live DOM before use. Prefer the validated `TemplatesPage.ts` for new tests against the editor.
