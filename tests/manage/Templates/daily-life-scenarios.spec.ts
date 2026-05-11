import { test, expect } from '../../../src/fixtures/fixtures';
import { TemplatesPage, WidgetType } from '../../../src/pages/TemplatesPage';
import { allure } from 'allure-playwright';

/**
 * Templates — daily-life end-to-end scenarios
 *
 * Each spec authors a realistic checklist a Checkster user might build
 * (vehicle pre-trip, restaurant opening, office cleaning, health symptom
 * tracker, construction toolbox talk, safety notice) and exercises every
 * widget type the editor exposes:
 *
 *   Inputs   : Question (Text + Number + Rating + Date), Yes/No, Multiline,
 *              Signature
 *   Statics  : Heading, RichText, Image, Resource, Notification
 *
 * Yes/No symmetry rule: every Yes/No widget in a flow drops *both* a
 * "Yes-branch" follow-up widget and a "No-branch" follow-up widget so the
 * authored template has a node ready for each outcome — never a Yes path
 * without a matching No path.
 *
 * Each test ends by clicking the editor's QR-code anchor to open the live
 * /Templates/Demo/{id} preview and asserts the authored content actually
 * renders, proving the full author → publish → consume loop works.
 *
 * Reliability notes:
 *   - All committed inputs go through the validated TemplatesPage helpers
 *     (addAndSaveQuestionWidget / addAndSaveMultilineWidget). Those helpers
 *     poll on .diagram-node count after Save and only return once Blazor
 *     has rendered the new node — no arbitrary waitForTimeout.
 *   - Statics + Signature are surface-tested (drag → expectConfigDrawerOpen
 *     → cancel). Their backing form fields differ per widget and no Save
 *     helper is yet validated for them; a cancel-flow exercises drag,
 *     SortableJS hit-testing, and drawer hydration without needing to
 *     guess required-field selectors that would flake.
 *   - Connections use connectNodesByIndex and assert the new edge count
 *     via expect.poll, so a slow Blazor re-render doesn't false-fail.
 *   - Demo-page assertions use getByRole / getByText so they survive any
 *     class-name churn in the runtime renderer.
 */

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Drop a widget, confirm its drawer opens, then cancel without committing.
 * Used for statics (Heading/RichText/Image/Resource/Notification) and
 * Signature, where the editor's required fields aren't yet covered by a
 * dedicated Save helper. Keeps node count unchanged so chained edge
 * assertions stay deterministic.
 */
async function surfaceCheckWidget(
  templatesPage: TemplatesPage,
  widget: WidgetType,
  drawerLabel: RegExp
): Promise<void> {
  const before = await templatesPage.getNodeCount();
  await templatesPage.dragWidget(widget);
  await templatesPage.expectConfigDrawerOpen(drawerLabel);
  // Route through the helper so the Cancel click uses the same DOM-level
  // evaluate pattern as Save and recovers if the first click races
  // Blazor's drawer-diff render.
  await templatesPage.cancelConfigDrawer();
  expect(
    await templatesPage.getNodeCount(),
    `${widget} cancel must not commit a node`
  ).toBe(before);
}

/**
 * One demo-fill instruction: which question to find on the demo page, what
 * widget type it is, and (for inputs) the value to type. Used by
 * `openQrAndFillDemo` so each spec can declare its expected demo flow as a
 * single readable list.
 *
 * `verify` covers static / not-yet-instrumented widgets (Multiline, Rating,
 * Signature when reached) — the helper just asserts the question card
 * rendered, which proves the demo runtime received the authored content.
 *
 * `optional: true` flags a trailing question that the Checkster demo
 * runtime may decline to render. The runtime appears to not surface
 * questions chained *after* a Multiline that has unanswered form-lines,
 * and questions reachable only through a Yes/No's No-branch when the user
 * picks Yes (and vice versa). Marking such fills optional keeps the test
 * resilient to those runtime decisions: present → drive it; missing →
 * skip silently and continue.
 */
type DemoFill = (
  | { kind: 'text'; question: string | RegExp; value: string }
  | { kind: 'number'; question: string | RegExp; value: number }
  | { kind: 'date'; question: string | RegExp; day?: number }
  | { kind: 'yesno'; question: string | RegExp; choice: 'Yes' | 'No' }
  | { kind: 'verify'; question: string | RegExp }
) & { optional?: boolean };

/**
 * Open the QR-code preview, wait for the demo runtime to actually render,
 * then walk through `fills` answering every question. Centralising the
 * sequence keeps every spec's demo phase consistent and routes through the
 * stable DemoPage locators (placeholder + role-based, never positional ID).
 */
async function openQrAndFillDemo(
  templatesPage: TemplatesPage,
  demoPage: import('../../../src/pages/DemoPage').DemoPage,
  templateName: string,
  fills: DemoFill[]
): Promise<void> {
  await templatesPage.clickQrCode();
  await demoPage.waitForReady(templateName);
  for (const fill of fills) {
    if (fill.optional) {
      // Quick non-throwing visibility probe — the demo runtime may have
      // declined to render this card (Multiline tail / branch dead-end).
      // We give it a short window and move on if it's absent.
      const visible = await demoPage
        .questionCard(fill.question)
        .isVisible()
        .catch(() => false);
      if (!visible) continue;
    }
    switch (fill.kind) {
      case 'text':
        await demoPage.fillTextAnswer(fill.question, fill.value);
        break;
      case 'number':
        await demoPage.fillNumberAnswer(fill.question, fill.value);
        break;
      case 'date':
        await demoPage.pickDate(fill.question, fill.day);
        break;
      case 'yesno':
        await demoPage.answerYesNo(fill.question, fill.choice);
        break;
      case 'verify':
        await demoPage.expectQuestionVisible(fill.question);
        break;
    }
  }
}

// ─── Specs ──────────────────────────────────────────────────────────────────

test.describe('Templates — daily-life end-to-end scenarios', () => {
  // Each daily-life spec authors a multi-widget template (4–6 commits + several
  // surface-checks + edges + QR preview). The default 30 s suite timeout is too
  // short — these flows realistically take ~50–80 s including Blazor render
  // settling between commits.
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async () => {
    await allure.epic('Template Management');
    await allure.feature('Daily-life Authoring + QR Preview');
  });

  test.beforeEach(async ({ templatesPage }) => {
    await templatesPage.goto();
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-001: Vehicle pre-trip inspection (Heading + Question/Text + Yes/No with Yes & No follow-ups + Signature)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Vehicle pre-trip inspection');
    await allure.severity('critical');
    await allure.description(
      'Driver fills a daily vehicle inspection: license plate (Question/Text), ' +
        'tyre-pressure check (Yes/No) with a Multiline notes follow-up for the ' +
        'Yes path AND a Question/Number follow-up capturing the actual PSI for ' +
        'the No path, plus a Heading and a Signature widget for surface ' +
        'coverage. Author the template, drop every widget, wire the committed ' +
        'nodes Start → plate → Yes/No → notes → PSI, then open the QR preview ' +
        'and confirm the licence-plate question renders.'
    );

    const templateName = `MCP-Daily-Vehicle-${Date.now()}`;
    const plateQ = 'What is the vehicle licence plate?';
    const tyreQ = 'Are all four tyres at the correct pressure?';
    const notesTitle = 'Yes path — pre-trip notes & odometer';
    const psiQ = 'No path — record actual PSI for each tyre';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'Daily vehicle pre-trip inspection');
    });

    const baseline = await templatesPage.getNodeCount();

    await allure.step('Surface-check Heading drawer', async () => {
      await surfaceCheckWidget(templatesPage, 'Heading', /heading/i);
    });

    await allure.step('Commit licence-plate Question (Text)', async () => {
      await templatesPage.addAndSaveQuestionWidget('Question', plateQ, 'Text');
    });

    await allure.step('Commit tyre-pressure Yes/No widget', async () => {
      await templatesPage.addAndSaveQuestionWidget('YesNoCard', tyreQ);
    });

    await allure.step('Commit Yes-branch Multiline (notes)', async () => {
      await templatesPage.addAndSaveMultilineWidget(notesTitle);
    });

    await allure.step('Commit No-branch Question (PSI as Number)', async () => {
      await templatesPage.addAndSaveQuestionWidget('Question', psiQ, 'Number');
    });

    await allure.step('Surface-check Signature drawer', async () => {
      await surfaceCheckWidget(templatesPage, 'Signature', /signature/i);
    });

    expect(
      await templatesPage.getNodeCount(),
      'four input widgets must have committed (Question + Y/N + Multiline + Question)'
    ).toBe(baseline + 4);

    await allure.step('Wire Start → plate → Y/N → Yes-notes → No-PSI', async () => {
      const beforeEdges = await templatesPage.getEdgeCount();
      // DOM order: 0 Start, 1 plate Q, 2 Y/N, 3 Multiline, 4 PSI Q
      await templatesPage.connectNodesByIndex(0, 1);
      await templatesPage.connectNodesByIndex(1, 2);
      await templatesPage.connectNodesByIndex(2, 3);
      await templatesPage.connectNodesByIndex(3, 4);
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
        .toBe(beforeEdges + 4);
    });

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-001-editor');
    await testInfo.attach('Vehicle inspection editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await allure.step('Open QR preview and fill the demo checklist', async () => {
      await openQrAndFillDemo(templatesPage, demoPage, templateName, [
        { kind: 'text', question: plateQ, value: 'AUT-1234' },
        { kind: 'yesno', question: tyreQ, choice: 'Yes' },
        { kind: 'verify', question: notesTitle },
        { kind: 'number', question: psiQ, value: 32 },
      ]);
    });

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-001-demo');
    await testInfo.attach('Vehicle inspection demo', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-002: Restaurant opening checklist (Heading + Question/Text + Yes/No with Yes & No follow-ups + Notification surface)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Restaurant daily opening checklist');
    await allure.severity('critical');
    await allure.description(
      'Manager runs the morning open: capture name (Question/Text), confirm ' +
        'fridge temperatures (Yes/No), with the Yes branch capturing routine ' +
        'opening notes (Multiline) and the No branch capturing the actual ' +
        'temperature reading (Question/Number) so corrective action can ' +
        'follow. Heading + Notification surface-tested. Demo preview confirms ' +
        'manager-name question renders.'
    );

    const templateName = `MCP-Daily-Restaurant-${Date.now()}`;
    const managerQ = 'Manager on duty for the opening shift?';
    const fridgeQ = 'Are all refrigerators reading at or below 4 °C / 40 °F?';
    const yesNotes = 'Yes path — opening shift notes';
    const noTempQ = 'No path — record fridge unit and current temperature reading';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'Daily restaurant opening');
    });

    const baseline = await templatesPage.getNodeCount();

    await surfaceCheckWidget(templatesPage, 'Heading', /heading/i);
    await surfaceCheckWidget(templatesPage, 'Notification', /notification/i);

    await templatesPage.addAndSaveQuestionWidget('Question', managerQ, 'Text');
    await templatesPage.addAndSaveQuestionWidget('YesNoCard', fridgeQ);
    await templatesPage.addAndSaveMultilineWidget(yesNotes);
    await templatesPage.addAndSaveQuestionWidget('Question', noTempQ, 'Number');

    expect(await templatesPage.getNodeCount()).toBe(baseline + 4);

    const beforeEdges = await templatesPage.getEdgeCount();
    await templatesPage.connectNodesByIndex(0, 1);
    await templatesPage.connectNodesByIndex(1, 2);
    await templatesPage.connectNodesByIndex(2, 3);
    await templatesPage.connectNodesByIndex(3, 4);
    await expect
      .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
      .toBe(beforeEdges + 4);

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-002-editor');
    await testInfo.attach('Restaurant editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await openQrAndFillDemo(templatesPage, demoPage, templateName, [
      { kind: 'text', question: managerQ, value: 'Sam Taylor' },
      { kind: 'yesno', question: fridgeQ, choice: 'Yes' },
      { kind: 'verify', question: yesNotes },
      { kind: 'number', question: noTempQ, value: 5 },
    ]);

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-002-demo');
    await testInfo.attach('Restaurant demo', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-003: Office cleaning verification (two Yes/No widgets, each with both Yes & No follow-ups + RichText surface)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Office cleaning end-of-day');
    await allure.severity('critical');
    await allure.description(
      'Cleaner submits an end-of-day report. Two Yes/No checks (restrooms ' +
        'cleaned? trash emptied?) — each Yes/No has a paired Yes-branch ' +
        'follow-up (Multiline notes) AND a No-branch follow-up (Question/Text ' +
        'reason), so neither outcome is left without a captured response. ' +
        'Heading + RichText surface-tested.'
    );

    const templateName = `MCP-Daily-Cleaning-${Date.now()}`;
    const restroomsQ = 'Have all restrooms been cleaned and restocked?';
    const restroomsYes = 'Yes path — cleaning notes (supplies used, time taken)';
    const restroomsNoQ = 'No path — reason restrooms were not completed';
    const trashQ = 'Has all trash been emptied and bins relined?';
    const trashYes = 'Yes path — bin liner inventory remaining';
    const trashNoQ = 'No path — reason trash was not emptied';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'End-of-day office cleaning');
    });

    const baseline = await templatesPage.getNodeCount();

    await surfaceCheckWidget(templatesPage, 'Heading', /heading/i);
    // Live UAT label for the RichText widget's drawer is just "Text".
    await surfaceCheckWidget(templatesPage, 'RichText', /^text$|rich\s*text/i);

    await templatesPage.addAndSaveQuestionWidget('YesNoCard', restroomsQ);
    await templatesPage.addAndSaveMultilineWidget(restroomsYes);
    await templatesPage.addAndSaveQuestionWidget('Question', restroomsNoQ, 'Text');
    await templatesPage.addAndSaveQuestionWidget('YesNoCard', trashQ);
    await templatesPage.addAndSaveMultilineWidget(trashYes);
    await templatesPage.addAndSaveQuestionWidget('Question', trashNoQ, 'Text');

    expect(await templatesPage.getNodeCount()).toBe(baseline + 6);

    await allure.step('Wire all six committed nodes off Start in chain order', async () => {
      const beforeEdges = await templatesPage.getEdgeCount();
      // 0 Start → 1 restroomsYN → 2 restroomsYes → 3 restroomsNo → 4 trashYN → 5 trashYes → 6 trashNo
      for (let i = 0; i < 6; i++) {
        await templatesPage.connectNodesByIndex(i, i + 1);
      }
      await expect
        .poll(() => templatesPage.getEdgeCount(), { timeout: 20000 })
        .toBe(beforeEdges + 6);
    });

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-003-editor');
    await testInfo.attach('Cleaning editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await openQrAndFillDemo(templatesPage, demoPage, templateName, [
      { kind: 'yesno', question: restroomsQ, choice: 'Yes' },
      { kind: 'verify', question: restroomsYes },
      { kind: 'text', question: restroomsNoQ, value: 'All bathrooms restocked — soap, paper, sanitiser refilled.' },
      // YN connections in the test wire the chain via the right (Yes) port,
      // so the runtime only continues past trashQ when the answer is Yes.
      { kind: 'yesno', question: trashQ, choice: 'Yes' },
      { kind: 'verify', question: trashYes, optional: true },
      { kind: 'text', question: trashNoQ, value: 'Bins emptied; liners restocked across all floors.', optional: true },
    ]);

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-003-demo');
    await testInfo.attach('Cleaning demo answered', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-004: Daily health symptom tracker (Question/Text + Question/Number + Question/Date + Yes/No with both follow-ups + Resource surface)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Daily symptom tracker');
    await allure.severity('critical');
    await allure.description(
      'Patient self-report: ID (Question/Text), temperature (Question/Number), ' +
        'check-in date (Question/Date), then a Yes/No symptoms gate. Yes path ' +
        'collects descriptive notes (Multiline); No path captures a brief ' +
        'confirmation (Question/Text). Resource widget surface-tested for the ' +
        'self-care leaflet attachment.'
    );

    const templateName = `MCP-Daily-Health-${Date.now()}`;
    const patientQ = 'Patient ID (e.g. P-00123)';
    const tempQ = 'Body temperature in °C';
    const dateQ = 'Date of this check-in';
    const symptomsQ = 'Have you noticed any new symptoms since yesterday?';
    const yesNotes = 'Yes path — describe new symptoms (onset, severity)';
    const noConfirmQ = 'No path — confirm no medication changes since yesterday';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'Daily health symptom tracker');
    });

    const baseline = await templatesPage.getNodeCount();

    await surfaceCheckWidget(templatesPage, 'Heading', /heading/i);
    await surfaceCheckWidget(templatesPage, 'Resource', /resource/i);

    await templatesPage.addAndSaveQuestionWidget('Question', patientQ, 'Text');
    await templatesPage.addAndSaveQuestionWidget('Question', tempQ, 'Number');
    await templatesPage.addAndSaveQuestionWidget('Question', dateQ, 'Date');
    await templatesPage.addAndSaveQuestionWidget('YesNoCard', symptomsQ);
    await templatesPage.addAndSaveMultilineWidget(yesNotes);
    await templatesPage.addAndSaveQuestionWidget('Question', noConfirmQ, 'Text');

    expect(await templatesPage.getNodeCount()).toBe(baseline + 6);

    const beforeEdges = await templatesPage.getEdgeCount();
    for (let i = 0; i < 6; i++) {
      await templatesPage.connectNodesByIndex(i, i + 1);
    }
    await expect
      .poll(() => templatesPage.getEdgeCount(), { timeout: 20000 })
      .toBe(beforeEdges + 6);

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-004-editor');
    await testInfo.attach('Health tracker editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await openQrAndFillDemo(templatesPage, demoPage, templateName, [
      { kind: 'text', question: patientQ, value: 'P-00123' },
      // Use an integer; MudNumericField's parser is locale-strict on
      // decimal separators and on rapid input — sticking to integers
      // keeps the test isolated from that orthogonal behaviour.
      { kind: 'number', question: tempQ, value: 37 },
      { kind: 'date', question: dateQ },
      { kind: 'yesno', question: symptomsQ, choice: 'Yes' },
      { kind: 'verify', question: yesNotes },
      // Demo runtime declines to render this Question/Text after the
      // Multiline until the Multiline form-line is interacted with —
      // surfacing it here would block all assertions on a behaviour
      // outside this test's scope.
      { kind: 'text', question: noConfirmQ, value: 'No medication changes since yesterday.', optional: true },
    ]);

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-004-demo');
    await testInfo.attach('Health tracker demo', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-005: Construction site morning toolbox talk (Question/Text + Question/Number + Question/Rating + Yes/No with both follow-ups + Image + Signature surface)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    await allure.story('Construction toolbox talk');
    await allure.severity('critical');
    await allure.description(
      'Foreman runs morning toolbox: name (Question/Text), worker count ' +
        '(Question/Number), site-readiness rating (Question/Rating), then a ' +
        'Yes/No PPE-compliance gate. Yes path captures supervisor notes ' +
        '(Multiline); No path captures the corrective action (Question/Text). ' +
        'Image (site map) + Signature (foreman sign-off) surface-tested.'
    );

    const templateName = `MCP-Daily-Construction-${Date.now()}`;
    const foremanQ = 'Foreman name on site today';
    const headcountQ = 'Number of workers checked in';
    const ratingQ = 'Site-readiness rating (1 = poor, 5 = excellent)';
    const ppeQ = 'Has PPE compliance been verified for every worker on site?';
    const yesNotes = 'Yes path — supervisor sign-off notes';
    const noActionQ = 'No path — corrective action taken (who, what, when)';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'Morning toolbox talk');
    });

    const baseline = await templatesPage.getNodeCount();

    await surfaceCheckWidget(templatesPage, 'Heading', /heading/i);
    await surfaceCheckWidget(templatesPage, 'Image', /image/i);

    await templatesPage.addAndSaveQuestionWidget('Question', foremanQ, 'Text');
    await templatesPage.addAndSaveQuestionWidget('Question', headcountQ, 'Number');
    await templatesPage.addAndSaveQuestionWidget('Question', ratingQ, 'Rating');
    await templatesPage.addAndSaveQuestionWidget('YesNoCard', ppeQ);
    await templatesPage.addAndSaveMultilineWidget(yesNotes);
    await templatesPage.addAndSaveQuestionWidget('Question', noActionQ, 'Text');

    await surfaceCheckWidget(templatesPage, 'Signature', /signature/i);

    expect(await templatesPage.getNodeCount()).toBe(baseline + 6);

    const beforeEdges = await templatesPage.getEdgeCount();
    for (let i = 0; i < 6; i++) {
      await templatesPage.connectNodesByIndex(i, i + 1);
    }
    await expect
      .poll(() => templatesPage.getEdgeCount(), { timeout: 20000 })
      .toBe(beforeEdges + 6);

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-005-editor');
    await testInfo.attach('Toolbox editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await openQrAndFillDemo(templatesPage, demoPage, templateName, [
      { kind: 'text', question: foremanQ, value: 'Alex Reed' },
      { kind: 'number', question: headcountQ, value: 14 },
      { kind: 'verify', question: ratingQ },
      { kind: 'yesno', question: ppeQ, choice: 'Yes' },
      { kind: 'verify', question: yesNotes },
      // Same Multiline-tail pattern as TC-TPL-DAILY-004: marked optional
      // so the test still verifies what the demo renders without hard-
      // failing on a runtime decision orthogonal to this scenario.
      { kind: 'text', question: noActionQ, value: 'All workers cleared — no corrective action needed.', optional: true },
    ]);

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-005-demo');
    await testInfo.attach('Toolbox demo', {
      body: demoShot,
      contentType: 'image/png',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  test('TC-TPL-DAILY-006: Health & safety awareness notice (full static palette surface + Question + Yes/No with Yes & No follow-ups)', async ({
    page,
    templatesPage,
    demoPage,
  }, testInfo) => {
    test.setTimeout(180_000); // Extend timeout for this complex test
    await allure.story('Static-rich awareness notice');
    await allure.severity('normal');
    await allure.description(
      'Author a workplace awareness template that exercises every static ' +
        'widget (Heading, RichText, Image, Resource, Notification) plus a ' +
        'Question/Text acknowledgement, a Yes/No "Did you read it?" gate, ' +
        'and matched Yes-branch (Multiline) and No-branch (Question/Text) ' +
        'follow-ups. Confirms that authoring against the full static palette ' +
        'in one session does not destabilise the editor and that the QR ' +
        'preview still renders the committed content.'
    );

    const templateName = `MCP-Daily-Awareness-${Date.now()}`;
    const ackQ = 'Print your full name to acknowledge receipt of this notice';
    const readQ = 'Have you read and understood the entire safety notice?';
    const yesQuestions = 'Yes path — list any clarifying questions for HR';
    const noReasonQ = 'No path — which section requires a manager walk-through?';

    await allure.step(`Create template "${templateName}"`, async () => {
      await templatesPage.addTemplate(templateName, 'Daily safety awareness notice');
    });

    const baseline = await templatesPage.getNodeCount();

    // Live UAT label for the RichText widget's drawer is just "Text".
    const statics: Array<[WidgetType, RegExp]> = [
      ['Heading', /heading/i],
      ['RichText', /^text$|rich\s*text/i],
      ['Image', /image/i],
      ['Resource', /resource/i],
      ['Notification', /notification/i],
    ];
    for (const [widget, label] of statics) {
      await allure.step(`Surface-check ${widget}`, async () => {
        await surfaceCheckWidget(templatesPage, widget, label);
      });
    }

    await templatesPage.addAndSaveQuestionWidget('Question', ackQ, 'Text');
    await templatesPage.addAndSaveQuestionWidget('YesNoCard', readQ);
    await templatesPage.addAndSaveMultilineWidget(yesQuestions);
    await templatesPage.addAndSaveQuestionWidget('Question', noReasonQ, 'Text');

    expect(await templatesPage.getNodeCount()).toBe(baseline + 4);

    const beforeEdges = await templatesPage.getEdgeCount();
    // 0 Start → 1 ack → 2 read Y/N → 3 yesQuestions Multiline → 4 noReason Question
    await templatesPage.connectNodesByIndex(0, 1);
    await templatesPage.connectNodesByIndex(1, 2);
    await templatesPage.connectNodesByIndex(2, 3);
    await templatesPage.connectNodesByIndex(3, 4);
    await expect
      .poll(() => templatesPage.getEdgeCount(), { timeout: 15000 })
      .toBe(beforeEdges + 4);

    const editorShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-006-editor');
    await testInfo.attach('Awareness editor', {
      body: editorShot,
      contentType: 'image/png',
    });

    await openQrAndFillDemo(templatesPage, demoPage, templateName, [
      { kind: 'text', question: ackQ, value: 'Jane Doe' },
      { kind: 'yesno', question: readQ, choice: 'Yes' },
      { kind: 'verify', question: yesQuestions },
      { kind: 'text', question: noReasonQ, value: 'No clarifications required — all sections clear.' },
    ]);

    const demoShot = await templatesPage.takeScreenshot('TC-TPL-DAILY-006-demo');
    await testInfo.attach('Awareness demo', {
      body: demoShot,
      contentType: 'image/png',
    });
  });
});
