import { test, expect } from '../../../../src/fixtures/fixtures';
import { allure } from 'allure-playwright';

/**
 * Templates Editor — drag-and-drop test suite
 *
 * The editor uses SortableJS 1.15 with `forceFallback: true`. Playwright's
 * built-in `locator.dragTo()` does not trip the library's drag-start
 * threshold; this suite exercises a multi-step mouse-driven drag instead
 * (see src/utils/sortableDrag.ts).
 *
 * Update TEMPLATE_ID to point at a stable test template in your UAT tenant.
 */

// A pre-existing template in UAT used as the editing target. If you regenerate
// test data, update this constant — or pull it from envConfig.
const TEMPLATE_ID = '7yraMb6LAwg';

test.describe('Templates Editor — Widget Drag and Drop', () => {
  test.beforeEach(async () => {
    await allure.epic('Template Management');
    await allure.feature('Drag-and-Drop Builder');
  });

  test.beforeEach(async ({ templatesPage }) => {
    await templatesPage.gotoEdit(TEMPLATE_ID);
    // Editor occasionally opens a config drawer if a node is selected from a
    // previous session — start clean.
    await templatesPage.closeConfigDrawer();
  });

  test('TC-TPL-001: Dragging a Yes/No widget opens its config drawer', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Drop Widget — Yes/No');
    await allure.severity('critical');
    await allure.description(
      'Drag the Yes/No widget from the library onto the canvas. The Blazor ' +
        'backend should respond by opening the Yes/No configuration drawer ' +
        'on the right (a node only renders after the drawer is saved).'
    );

    await allure.step('Drop the Yes/No widget on the canvas', async () => {
      await templatesPage.dragWidget('YesNoCard');
    });

    await allure.step('Yes/No config drawer opens', async () => {
      await templatesPage.expectConfigDrawerOpen(/yes\s*\/\s*no/i);
    });

    const screenshot = await templatesPage.takeScreenshot('TC-TPL-001-yesno-drawer');
    await testInfo.attach('Yes/No drawer', { body: screenshot, contentType: 'image/png' });

    // Cancel without saving so the test leaves the template untouched.
    await templatesPage.configDrawerCancelButton.click();
    await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });
  });

  test('TC-TPL-002: Dragging a Question widget opens its config drawer', async ({
    templatesPage,
  }, testInfo) => {
    await allure.story('Drop Widget — Question');
    await allure.severity('normal');

    await templatesPage.dragWidget('Question');
    await templatesPage.expectConfigDrawerOpen(/question/i);

    const screenshot = await templatesPage.takeScreenshot('TC-TPL-002-question-drawer');
    await testInfo.attach('Question drawer', { body: screenshot, contentType: 'image/png' });

    await templatesPage.configDrawerCancelButton.click();
    await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });
  });

  test('TC-TPL-003: Cancelling the config drawer leaves node count unchanged', async ({
    templatesPage,
  }) => {
    await allure.story('Cancelled Drop');
    await allure.severity('normal');
    await allure.description(
      'A widget is only committed to the diagram after the config drawer ' +
        'is saved. Cancelling should leave the node count unchanged.'
    );

    const before = await templatesPage.getNodeCount();

    await templatesPage.dragWidget('Heading');
    await templatesPage.expectConfigDrawerOpen(/heading/i);
    await templatesPage.configDrawerCancelButton.click();
    await expect(templatesPage.configDrawer).toBeHidden({ timeout: 5000 });

    const after = await templatesPage.getNodeCount();
    expect(after).toBe(before);
  });
});
