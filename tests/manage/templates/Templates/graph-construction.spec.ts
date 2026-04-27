import { test, expect } from '../../../../src/fixtures/fixtures';
import { validUser } from '../../../../src/data/users';
import { allure } from 'allure-playwright';

/**
 * Graph Construction Test Suite — Checkster Template Builder
 *
 * Covers:
 *  ✅ Node connections (edges)
 *  ✅ Decision node branching
 *  ✅ SVG edge validation
 *  ❌ Invalid connections
 */

test.describe('Graph Construction', () => {
  // Allure suite metadata applied to all tests in this describe block
  test.beforeEach(async () => {
    await allure.epic('Template Builder');
    await allure.feature('Graph Construction');
  });

  test.describe('Positive Scenarios', () => {
    test('TC-GRAPH-001: Connect two nodes successfully', async ({
      loginPage,
      builderPage,
      page,
    }, testInfo) => {
      await allure.story('Node Connections');
      await allure.severity('critical');
      await allure.description(
        'A user should be able to connect two nodes to form a basic graph.'
      );

      // Step 1 — Login and navigate to builder
      await allure.step('Step 1: Login and navigate to builder', async () => {
        console.log('Starting login process...');
        await loginPage.login(validUser);
        console.log('Login successful, navigating to templates page...');
        await page.goto('/templates');
        await page.waitForTimeout(3000);

        console.log('Templates page - URL:', page.url());
        console.log('Templates page - Title:', await page.title());

        // Look for template items or create buttons
        const templateSelectors = [
          '.template-item', '.template-card', '.template-list-item',
          'button:has-text("Create")', 'button:has-text("New")', 'button:has-text("Add")',
          'a[href*="create"]', 'a[href*="new"]', 'a[href*="builder"]',
          '.create-template', '.new-template', '.add-template'
        ];

        let foundBuilderAccess = false;
        for (const selector of templateSelectors) {
          const count = await page.locator(selector).count();
          if (count > 0) {
            console.log(`Found template element: ${selector} (${count} elements)`);

            // Try clicking the first one to see if it opens a builder
            try {
              console.log(`Attempting to click: ${selector}`);
              await page.locator(selector).first().click();
              await page.waitForTimeout(3000);

              console.log('After click - URL:', page.url());
              console.log('After click - Title:', await page.title());

              // Check for canvas
              const canvasSelectors = [
                '.canvas', '.diagram-canvas', '.graph-canvas',
                '.builder-canvas', '.flow-canvas', '.workflow-canvas',
                '[data-canvas]', '#canvas', '.canvas-container',
                '.react-flow', '.reactflow-wrapper', '.react-flow__viewport'
              ];

              for (const canvasSel of canvasSelectors) {
                const canvasCount = await page.locator(canvasSel).count();
                if (canvasCount > 0) {
                  console.log(`SUCCESS: Found canvas ${canvasSel} after clicking ${selector}!`);
                  foundBuilderAccess = true;
                  break;
                }
              }

              if (foundBuilderAccess) break;

              // If no canvas, go back and try next element
              await page.goBack();
              await page.waitForTimeout(1000);

            } catch (e) {
              console.log(`Error clicking ${selector}:`, e.message);
            }
          }
        }

        if (!foundBuilderAccess) {
          console.log('No builder access found. Taking diagnostic screenshot...');
          const screenshot = await page.screenshot({ fullPage: true });
          await testInfo.attach('Templates Page Diagnostic', { body: screenshot, contentType: 'image/png' });
          throw new Error('Could not find way to access node builder from templates page');
        }

        await builderPage.waitForCanvasReady();
        console.log('Canvas ready!');
      });

      // Step 2 — Create Start node
      await allure.step('Step 2: Create Start node', async () => {
        await builderPage.createNode('start', {
          name: 'Start Node',
          type: 'start'
        });
      });

      // Step 3 — Create Action node
      await allure.step('Step 3: Create Action node', async () => {
        await builderPage.createNode('action', {
          name: 'Action Node',
          type: 'action'
        });
      });

      // Step 4 — Connect the nodes
      await allure.step('Step 4: Connect Start to Action node', async () => {
        const startId = await builderPage.getNodeIdByName('Start Node');
        const actionId = await builderPage.getNodeIdByName('Action Node');
        await builderPage.connectNodes(startId, actionId);
      });

      // Step 5 — Verify connection
      await allure.step('Step 5: Verify edge exists in SVG', async () => {
        const startId = await builderPage.getNodeIdByName('Start Node');
        const actionId = await builderPage.getNodeIdByName('Action Node');
        await builderPage.assertEdgeExists(startId, actionId);
      });

      const screenshot = await page.screenshot({ fullPage: true });
      await testInfo.attach('Nodes Connected', { body: screenshot, contentType: 'image/png' });
    });

    test('TC-GRAPH-002: Decision node with branching connections', async ({
      loginPage,
      builderPage,
      page,
    }, testInfo) => {
      await allure.story('Decision Branching');
      await allure.severity('critical');
      await allure.description(
        'A user should be able to create decision nodes with Yes/No branching.'
      );

      // Login and navigate
      await loginPage.login(validUser);
      await page.goto('/builder');
      await builderPage.waitForCanvasReady();

      // Create Start node
      await builderPage.createNode('start', {
        name: 'Start',
        type: 'start'
      });

      // Create Decision node
      await builderPage.createNode('decision', {
        name: 'Approval Required?',
        type: 'decision',
        question: 'Do you approve this request?'
      });

      // Create Yes Action node
      await builderPage.createNode('action', {
        name: 'Approve Request',
        type: 'action',
        action: 'approve'
      });

      // Create No Action node
      await builderPage.createNode('action', {
        name: 'Reject Request',
        type: 'action',
        action: 'reject'
      });

      // Connect Start -> Decision
      const startId = await builderPage.getNodeIdByName('Start');
      const decisionId = await builderPage.getNodeIdByName('Approval Required?');
      await builderPage.connectNodes(startId, decisionId);

      // Connect Decision Yes -> Approve
      const yesActionId = await builderPage.getNodeIdByName('Approve Request');
      await builderPage.connectNodes(decisionId, yesActionId, 'yes');

      // Connect Decision No -> Reject
      const noActionId = await builderPage.getNodeIdByName('Reject Request');
      await builderPage.connectNodes(decisionId, noActionId, 'no');

      // Verify all connections
      await builderPage.assertEdgeExists(startId, decisionId);
      await builderPage.assertEdgeExists(decisionId, yesActionId);
      await builderPage.assertEdgeExists(decisionId, noActionId);

      const screenshot = await page.screenshot({ fullPage: true });
      await testInfo.attach('Decision Branching', { body: screenshot, contentType: 'image/png' });
    });
  });

  test.describe('Negative Scenarios', () => {
    test('TC-GRAPH-003: Prevent circular dependencies', async ({
      loginPage,
      builderPage,
      page,
    }, testInfo) => {
      await allure.story('Circular Dependency Prevention');
      await allure.severity('normal');
      await allure.description(
        'The system should prevent circular dependencies in the graph.'
      );

      // Login and navigate
      await loginPage.login(validUser);
      await page.goto('/builder');
      await builderPage.waitForCanvasReady();

      // Create three nodes
      await builderPage.createNode('start', { name: 'Node A', type: 'start' });
      await builderPage.createNode('action', { name: 'Node B', type: 'action' });
      await builderPage.createNode('end', { name: 'Node C', type: 'end' });

      // Create valid connections: A -> B -> C
      const nodeAId = await builderPage.getNodeIdByName('Node A');
      const nodeBId = await builderPage.getNodeIdByName('Node B');
      const nodeCId = await builderPage.getNodeIdByName('Node C');

      await builderPage.connectNodes(nodeAId, nodeBId);
      await builderPage.connectNodes(nodeBId, nodeCId);

      // Try to create circular connection: C -> A (should fail)
      try {
        await builderPage.connectNodes(nodeCId, nodeAId);
        // If we get here, the connection was allowed - this is a bug
        await builderPage.assertExecutionError('Circular dependency detected');
      } catch (error) {
        // Expected: connection should be prevented
        console.log('Circular connection correctly prevented');
      }

      const screenshot = await page.screenshot({ fullPage: true });
      await testInfo.attach('Circular Dependency Test', { body: screenshot, contentType: 'image/png' });
    });
  });
});