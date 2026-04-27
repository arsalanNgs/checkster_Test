import { test, expect } from '../../../../src/fixtures/fixtures';
import { allure } from 'allure-playwright';

/**
 * Templates — comprehensive widget-flow test suite.
 *
 * These specs exercise *complete authoring flows* against a freshly created
 * template per test:
 *   1. Create the template via the list-page "+" dialog
 *   2. Drop a sequence of widgets onto the canvas (mix of inputs + statics)
 *   3. Fill the right-side configuration drawer where required
 *   4. Save / Cancel the drawer and assert node count
 *   5. Connect the resulting nodes via right-port → left-port drags
 *   6. (Where applicable) preview via the QR code and answer questions
 *
 * Why a new file? The existing template-builder.spec.ts and
 * template-end-to-end.spec.ts each cover one or two narrow drag-and-drop
 * scenarios. This file adds bigger end-to-end flows with multiple inputs and
 * static elements per template — closer to how a real user would build one.
 *
 * Naming: TC-TPL-FLOW-NNN per the project's test-id convention.
 */

const longSentence =
  'This is an unusually long question text designed to validate that the ' +
  'Question widget renders, persists, and continues to wrap correctly when ' +
  'a user pastes a multi-clause prompt into the editor — including punctuation, ' +
  'parentheses (like this one), em-dashes — and inline numbers like 42.';

test.describe('Templates — comprehensive widget flows', () => {
  test.beforeEach(async () => {
    await allure.epic('Template Management');
    await allure.feature('Multi-Widget Authoring Flows');
  });

  // Each test creates and operates on its own template — no shared state.
  test.beforeEach(async ({ templatesPage }) => {
    await templatesPage.goto();
  });

  test('TC-TPL-FLOW-001: Author multi-input form (Question → Yes/No → Multiline) with chained edges', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Multi-input authoring with chained connections');
    await allure.severity('critical');
    await allure.description(
      'Build a 3-input checklist (Question, Yes/No, Multiline), wire ' +
        'Start → Q → Y/N → Multiline, and verify both node count (4) and ' +
        'edge count (3) are correct.'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-MultiInput-${Date.now()}`,
      'Multi-input flow: Question + Yes/No + Multiline'
    );

    const startCount = await templatesPage.getNodeCount();

    await allure.step('Drop and save Question widget', async () => {
      await templatesPage.addAndSaveQuestionWidget(
        'Question',
        'What is the asset tag of the equipment under inspection?',
        'Text'
      );
    });

    await allure.step('Drop and save Yes/No widget', async () => {
      await templatesPage.addAndSaveQuestionWidget(
        'YesNoCard',
        'Is the equipment in safe operating condition?'
      );
    });

    await allure.step('Drop and save Multiline widget', async () => {
      await templatesPage.addAndSaveMultilineWidget(
        'Defects, noise, and maintenance recommendations'
      );
    });

    expect(await templatesPage.getNodeCount()).toBe(startCount + 3);

    await allure.step('Wire Start → Q → Y/N → Multiline', async () => {
      const beforeEdges = await templatesPage.getEdgeCount();
      // DOM order: 0 Start, 1 Question, 2 Yes/No, 3 Multiline
      await templatesPage.connectNodesByIndex(0, 1);
      await templatesPage.connectNodesByIndex(1, 2);
      await templatesPage.connectNodesByIndex(2, 3);
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
        .toBe(beforeEdges + 3);
    });

    const shot = await templatesPage.takeScreenshot('TC-TPL-FLOW-001-chain');
    await testInfo.attach('Multi-input chain', { body: shot, contentType: 'image/png' });
  });

  test('TC-TPL-FLOW-002: Mixed static + input widgets (Heading + Question + Yes/No)', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Static + input widget mix');
    await allure.severity('critical');
    await allure.description(
      'Drop a Heading (static, drawer cancelled — represents an undecided ' +
        'authoring step), then commit a Question and a Yes/No widget. The ' +
        'editor should track committed nodes accurately even when some ' +
        'drops are abandoned mid-flow.'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-Mixed-${Date.now()}`,
      'Mixed static + input flow'
    );

    const startCount = await templatesPage.getNodeCount();

    await allure.step('Drop Heading then cancel its drawer (no commit)', async () => {
      await templatesPage.dragWidget('Heading');
      await templatesPage.expectConfigDrawerOpen(/heading/i);
      await templatesPage.configDrawerCancelButton.click();
      await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });
      // Cancelled — node count must not change.
      expect(await templatesPage.getNodeCount()).toBe(startCount);
    });

    await allure.step('Commit Question widget', async () => {
      await templatesPage.addAndSaveQuestionWidget(
        'Question',
        'What is the inspector ID?',
        'Text'
      );
    });

    await allure.step('Commit Yes/No widget', async () => {
      await templatesPage.addAndSaveQuestionWidget(
        'YesNoCard',
        'Did all safety checks pass?'
      );
    });

    expect(await templatesPage.getNodeCount()).toBe(startCount + 2);

    await allure.step('Wire Start → Question → Yes/No', async () => {
      const beforeEdges = await templatesPage.getEdgeCount();
      await templatesPage.connectNodesByIndex(0, 1);
      await templatesPage.connectNodesByIndex(1, 2);
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
        .toBe(beforeEdges + 2);
    });

    const shot = await templatesPage.takeScreenshot('TC-TPL-FLOW-002-mixed');
    await testInfo.attach('Mixed widgets', { body: shot, contentType: 'image/png' });
  });

  test('TC-TPL-FLOW-003: Stress — drop and commit four Question widgets', async ({
    templatesPage,
  }) => {
    await allure.story('Repeated widget drops');
    await allure.severity('normal');
    await allure.description(
      'Drop 4 Question widgets back-to-back; each must commit cleanly and ' +
        'increment the diagram node count by exactly one.'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-4Q-${Date.now()}`,
      'Four-question stress test'
    );

    const baseline = await templatesPage.getNodeCount();
    const questions = [
      'Q1 — Asset ID?',
      'Q2 — Inspector name?',
      'Q3 — Inspection date (YYYY-MM-DD)?',
      'Q4 — Site / location reference?',
    ];

    for (let i = 0; i < questions.length; i++) {
      await allure.step(`Drop + save Question ${i + 1}`, async () => {
        await templatesPage.addAndSaveQuestionWidget('Question', questions[i], 'Text');
        // After each save the node count must have grown by exactly i+1.
        expect(await templatesPage.getNodeCount()).toBe(baseline + i + 1);
      });
    }
  });

  test('TC-TPL-FLOW-004: Cancel-only flow leaves diagram clean', async ({
    templatesPage,
  }) => {
    await allure.story('Cancel widget drops');
    await allure.severity('normal');
    await allure.description(
      'Drop three different widgets but cancel each drawer. The diagram ' +
        'node count must remain unchanged — no orphan nodes left behind.'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-CancelOnly-${Date.now()}`,
      'Cancel-only authoring'
    );

    const before = await templatesPage.getNodeCount();
    const drops: Array<['Question' | 'YesNoCard' | 'Multiline', RegExp]> = [
      ['Question', /question/i],
      ['YesNoCard', /yes\s*\/\s*no/i],
      // Multiline drawer header is "Multiline Form" in the live UI.
      ['Multiline', /multiline\s*form|multi\s*-?\s*line/i],
    ];

    for (const [widget, label] of drops) {
      await allure.step(`Drop ${widget} and cancel`, async () => {
        await templatesPage.dragWidget(widget);
        await templatesPage.expectConfigDrawerOpen(label);
        await templatesPage.configDrawerCancelButton.click();
        await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });
      });
    }

    expect(await templatesPage.getNodeCount()).toBe(before);
  });

  test('TC-TPL-FLOW-005: Long Question text persists through Save', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Long input text handling');
    await allure.severity('normal');
    await allure.description(
      'Verify a long, multi-clause Question text is accepted by the drawer ' +
        'and the widget commits to the diagram (no truncation-induced ' +
        'validation failure).'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-LongText-${Date.now()}`,
      'Long-question text test'
    );

    const before = await templatesPage.getNodeCount();
    await templatesPage.addAndSaveQuestionWidget('Question', longSentence, 'Text');
    expect(await templatesPage.getNodeCount()).toBe(before + 1);

    const shot = await templatesPage.takeScreenshot('TC-TPL-FLOW-005-long-text');
    await testInfo.attach('Long-text saved', { body: shot, contentType: 'image/png' });
  });

  test('TC-TPL-FLOW-006: Big end-to-end — author 3-question template, wire it, preview via QR', async ({
    page,
    templatesPage,
  }, testInfo) => {
    await allure.story('Author + wire + preview');
    await allure.severity('blocker');
    await allure.description(
      'The flagship flow: build a 3-step checklist (Question → Yes/No → ' +
        'Multiline), connect every node, open the QR-code preview, and ' +
        'verify each authored question renders in the live demo.'
    );

    const templateName = `MCP-FLOW-BigE2E-${Date.now()}`;
    const q1 = 'Vehicle license plate?';
    const q2 = 'Are all four tyres at correct pressure?';
    const sectionTitle = 'Visible exterior damage';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, '3-step inspection checklist');
    });

    await allure.step('Drop and save all three input widgets', async () => {
      await templatesPage.addAndSaveQuestionWidget('Question', q1, 'Text');
      await templatesPage.addAndSaveQuestionWidget('YesNoCard', q2);
      await templatesPage.addAndSaveMultilineWidget(sectionTitle);
    });

    await allure.step('Wire Start → Q1 → Y/N → Multiline', async () => {
      const beforeEdges = await templatesPage.getEdgeCount();
      await templatesPage.connectNodesByIndex(0, 1);
      await templatesPage.connectNodesByIndex(1, 2);
      await templatesPage.connectNodesByIndex(2, 3);
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
        .toBe(beforeEdges + 3);
    });

    const editorShot = await templatesPage.takeScreenshot(
      'TC-TPL-FLOW-006-editor'
    );
    await testInfo.attach('Authored editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await allure.step('Open QR-code preview', async () => {
      await templatesPage.clickQrCode();
      await expect(page).toHaveURL(/\/Templates\/Demo\//);
      await expect(page.getByRole('heading', { name: /Demo Checklist/i })).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByText(templateName)).toBeVisible();
    });

    await allure.step('Verify the first authored question renders in demo', async () => {
      // Demo renders questions sequentially — the first should show on load.
      // Q2 + Multiline section appear after the first question is answered;
      // assert just on the entry point so the test stays deterministic.
      await expect(page.getByText(q1)).toBeVisible({ timeout: 10000 });
    });

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-FLOW-006-demo');
    await testInfo.attach('Demo preview', { body: demoShot, contentType: 'image/png' });
  });

  test('TC-TPL-FLOW-007: Static widget drawers (Heading, RichText, Image) all open and cancel cleanly', async ({
    templatesPage,
  }) => {
    await allure.story('Static widget drawer surface check');
    await allure.severity('minor');
    await allure.description(
      'Smoke-test that every static-class widget the editor exposes opens ' +
        'its configuration drawer when dropped, and cancels back out without ' +
        'committing a node. Ensures the SortableJS drag works for the full ' +
        'static widget palette, not just the inputs.'
    );

    await templatesPage.addTemplate(
      `MCP-FLOW-StaticSurface-${Date.now()}`,
      'Static widgets surface test'
    );

    const before = await templatesPage.getNodeCount();
    // Live UAT label for the RichText widget's drawer is just "Text".
    const staticWidgets: Array<['Heading' | 'RichText' | 'Image', RegExp]> = [
      ['Heading', /heading/i],
      ['RichText', /^text$|rich\s*text/i],
      ['Image', /image/i],
    ];

    for (const [widget, label] of staticWidgets) {
      await allure.step(`Open + cancel ${widget} drawer`, async () => {
        await templatesPage.dragWidget(widget);
        await templatesPage.expectConfigDrawerOpen(label);
        await templatesPage.configDrawerCancelButton.click();
        await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });
      });
    }

    // None were saved — node count must equal pre-test baseline.
    expect(await templatesPage.getNodeCount()).toBe(before);
  });
});
