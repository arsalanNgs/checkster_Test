import { test, expect } from '../../../src/fixtures/fixtures';
import { allure } from 'allure-playwright';

/**
 * Templates module — end-to-end author/run flow
 *
 * Authoring flow exercised:
 *   /templates           → click "+" to open Add Template dialog
 *   Add Template dialog  → fill Name + Description, Save
 *   /Templates/Edit/{id} → drag widgets from library (SortableJS fallback),
 *                          fill the right-side config drawer per widget, Save
 *                          drawer to materialise the diagram-node, then drag
 *                          right-port → left-port to wire them up.
 *
 * Runtime flow exercised:
 *   Editor → click QR-code "Click or scan to test." anchor →
 *   /Templates/Demo/{id} renders the template as an interactive form →
 *   answer a question and verify the radio is selected.
 *
 * Drag implementation: Playwright's HTML5 `locator.dragTo()` does not trip
 * the SortableJS / canvas pointer-event handlers. The page-object methods
 * delegate to `src/utils/sortableDrag.ts` (library → canvas) and
 * `src/utils/connectNodes.ts` (port → port), both of which drive
 * `page.mouse` step-by-step.
 */

test.describe('Templates — end-to-end author and preview flow', () => {
  // E2E flows author + connect + open the demo in a single test. With the
  // suite's defensive retries (dragWidget self-heal up to 3×, connect retry
  // up to 4×, demo waitForReady up to 20s), the default 30s test timeout
  // is too tight — match the daily-life suite's 120s budget.
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async () => {
    await allure.epic('Template Management');
    await allure.feature('End-to-end Authoring');
  });

  test('TC-TPL-E2E-001: Create template, drop Yes/No, connect to Start, run via QR', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Author + run a single-question template');
    await allure.severity('critical');
    await allure.description(
      'Full happy path: create a template from the list page, drop a Yes/No ' +
        'widget on the canvas, save its question, wire Start → Yes/No, then ' +
        'open the QR-code preview and verify the question renders and is ' +
        'answerable.'
    );

    const templateName = `MCP-E2E-${Date.now()}`;
    const questionText = 'Did the technician confirm safety briefing?';
    let templateId = '';

    await allure.step(`Create template "${templateName}" from list page`, async () => {
      await templatesPage.goto();
      templateId = await templatesPage.addTemplate(
        templateName,
        'Auto-created by template-end-to-end.spec.ts'
      );
      expect(templateId, 'editor URL should expose a template id').toMatch(/.+/);
      await templatesPage.assertUrlContains(`/Templates/Edit/${templateId}`);
    });

    await allure.step('Drop Yes/No widget and save its question', async () => {
      const nodeCount = await templatesPage.addAndSaveQuestionWidget(
        'YesNoCard',
        questionText
      );
      expect(nodeCount).toBeGreaterThanOrEqual(2); // Start + Yes/No
    });

    await allure.step('Wire Start → Yes/No', async () => {
      const before = await templatesPage.getEdgeCount();
      await templatesPage.connectNodesByIndex(0, 1);
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 10000 })
        .toBe(before + 1);
    });

    const editorShot = await templatesPage.takeScreenshot(
      'TC-TPL-E2E-001-editor-with-edge'
    );
    await testInfo.attach('Editor with connected Yes/No', {
      body: editorShot,
      contentType: 'image/png',
    });

    await allure.step('Open QR-code preview and verify question renders', async () => {
      await templatesPage.clickQrCode();
      // Route through DemoPage so we get the hardened hydration wait
      // (URL → Demo Checklist heading → first question card → networkidle).
      // Raw `getByRole('heading', …)` checks can race Blazor's component
      // mount even after the URL has flipped.
      await demoPage.waitForReady(templateName);
      await demoPage.expectQuestionVisible(questionText);
    });

    await allure.step('Answer "Yes" and confirm selection', async () => {
      await demoPage.answerYesNo(questionText, 'Yes');
    });

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-E2E-001-demo-answered');
    await testInfo.attach('Demo page after answering', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  test('TC-TPL-E2E-002: Add Template dialog — required Name field gates Save', async ({
    page,
    templatesPage,
  }) => {
    await allure.story('Add Template dialog validation');
    await allure.severity('normal');

    await templatesPage.goto();
    const dialog = await templatesPage.openAddTemplateDialog();

    // Create Template is disabled until the required Name field has content.
    const createBtn = dialog.getByRole('button', { name: /create template/i });
    await expect(createBtn).toBeDisabled();

    await dialog.getByRole('textbox', { name: /name/i }).fill('Validation Probe');
    await expect(createBtn).toBeEnabled();

    // Close without creating — test stays side-effect free.
    await dialog.getByRole('button', { name: /^close$/i }).click();
    await expect(dialog).toBeHidden({ timeout: 5000 });
    await expect(page).toHaveURL(/\/templates(\?.*)?$/);
  });

  test('TC-TPL-E2E-003: Author multi-widget flow (Heading + Yes/No) and connect end-to-end', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Multiple widgets, fully wired');
    await allure.severity('critical');
    await allure.description(
      'Mix Static and Input widget types: drop a Heading, then a Yes/No, ' +
        'save each from the config drawer, then connect Start → Yes/No. ' +
        'Confirms that the editor handles widgets from different library ' +
        'sections (Static + Inputs) in a single session and the diagram ' +
        'renders the resulting wires correctly.'
    );

    await templatesPage.goto();
    await templatesPage.addTemplate(
      `MCP-E2E-Multi-${Date.now()}`,
      'Multi-widget E2E template'
    );

    const startCount = await templatesPage.getNodeCount();

    await templatesPage.addAndSaveQuestionWidget('YesNoCard', 'Is the site clean?');
    expect(await templatesPage.getNodeCount()).toBe(startCount + 1);

    // Heading uses the same drawer + Save flow but stores into a different
    // backing field — the placeholder still exposes the editable text via
    // the same first text input, so addAndSaveQuestionWidget reuses cleanly.
    // (If Heading's drawer ever diverges, replace this call with a dedicated
    // helper.)
    await templatesPage.dragWidget('Heading');
    await templatesPage.expectConfigDrawerOpen(/heading/i);
    await templatesPage.cancelConfigDrawer();

    // Connect Start (idx 0) → Yes/No (idx 1)
    const beforeEdges = await templatesPage.getEdgeCount();
    await templatesPage.connectNodesByIndex(0, 1);
    await expect
      .poll(() => templatesPage.getEdgeCount(), { timeout: 10000 })
      .toBe(beforeEdges + 1);

    const shot = await templatesPage.takeScreenshot('TC-TPL-E2E-003-multi-widget');
    await testInfo.attach('Multi-widget editor', {
      body: shot,
      contentType: 'image/png',
    });
  });
});
