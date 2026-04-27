import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './BasePage';

/**
 * BuilderPage — Page Object Model for the Checkster node-based template builder.
 *
 * The application uses Blazor with MudBlazor components for the UI.
 * Key elements:
 * - Widget library: sidebar with draggable node types
 * - Canvas: main diagram area where nodes are placed
 * - Modals: MudBlazor dialogs for node configuration
 * - SVG layer: renders connections between nodes
 * - Execution: run templates with user input handling
 */

export interface NodeConfig {
  name: string;
  description?: string;
  type: 'start' | 'action' | 'decision' | 'end';
  [key: string]: any;
}

export class BuilderPage extends BasePage {
  // ─── Main UI Elements ───────────────────────────────────────────────────────

  /** Widget library sidebar containing draggable node types */
  readonly widgetLibrary: Locator;

  /** Main canvas area where nodes are dropped and displayed */
  readonly canvas: Locator;

  /** SVG layer containing connection edges */
  readonly svgLayer: Locator;

  /** Execute button to run the template */
  readonly executeButton: Locator;

  // ─── Modal Elements ─────────────────────────────────────────────────────────

  /** Node configuration modal (MudBlazor dialog) */
  readonly nodeConfigModal: Locator;

  /** Modal title */
  readonly modalTitle: Locator;

  /** Name input field in modal */
  readonly modalNameInput: Locator;

  /** Description input field in modal */
  readonly modalDescriptionInput: Locator;

  /** Submit button in modal */
  readonly modalSubmitButton: Locator;

  /** Cancel button in modal */
  readonly modalCancelButton: Locator;

  /** Error messages in modal */
  readonly modalErrors: Locator;

  // ─── Execution Elements ─────────────────────────────────────────────────────

  /** User input modal for decision nodes */
  readonly userInputModal: Locator;

  /** Yes button in user input modal */
  readonly userInputYesButton: Locator;

  /** No button in user input modal */
  readonly userInputNoButton: Locator;

  /** Execution log/results area */
  readonly executionLog: Locator;

  /** Error messages during execution */
  readonly executionErrors: Locator;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    // Main UI elements
    this.widgetLibrary = page.locator('.widget-library, .sidebar');
    this.canvas = page.locator('.canvas, .diagram-canvas');
    this.svgLayer = page.locator('.canvas svg, .diagram-svg');
    this.executeButton = page.locator('button.execute, button.run-template');

    // Modal elements (MudBlazor dialogs)
    this.nodeConfigModal = page.locator('.mud-dialog, .node-config-modal');
    this.modalTitle = page.locator('.mud-dialog .mud-dialog-title');
    this.modalNameInput = page.locator('.mud-dialog input[name="name"], .mud-dialog .mud-input-slot').first();
    this.modalDescriptionInput = page.locator('.mud-dialog textarea[name="description"], .mud-dialog .mud-input-slot').nth(1);
    this.modalSubmitButton = page.locator('.mud-dialog button.mud-button-filled-primary, .mud-dialog .submit-btn');
    this.modalCancelButton = page.locator('.mud-dialog button.mud-button-text, .mud-dialog .cancel-btn');
    this.modalErrors = page.locator('.mud-dialog .mud-alert, .mud-dialog .validation-errors');

    // Execution elements
    this.userInputModal = page.locator('.user-input-modal, .decision-modal');
    this.userInputYesButton = page.locator('.user-input-modal button.yes, .user-input-modal .mud-button-filled-primary');
    this.userInputNoButton = page.locator('.user-input-modal button.no, .user-input-modal .mud-button-text');
    this.executionLog = page.locator('.execution-log, .results-panel');
    this.executionErrors = page.locator('.execution-errors, .error-panel');
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate to the template builder page.
   */
  async goto(): Promise<void> {
    await this.navigate('/builder'); // Adjust path as needed
    await this.waitForPageLoad();
    await this.canvas.waitFor({ state: 'visible', timeout: 20000 });
  }

  // ─── Node Creation Actions ─────────────────────────────────────────────────

  /**
   * Drag a node from the widget library to the canvas.
   */
  async dragNodeToCanvas(nodeType: string, position?: { x: number; y: number }): Promise<void> {
    const nodeSelector = `.widget-library [data-node-type="${nodeType}"], .widget-library .node-item:has-text("${nodeType}")`;
    const nodeElement = this.page.locator(nodeSelector).first();

    await nodeElement.waitFor({ state: 'visible' });

    // Get canvas bounds for drop position
    const canvasBox = await this.canvas.boundingBox();
    if (!canvasBox) throw new Error('Canvas not found');

    const dropX = position?.x ?? canvasBox.x + canvasBox.width / 2;
    const dropY = position?.y ?? canvasBox.y + canvasBox.height / 2;

    // Perform drag and drop
    await nodeElement.dragTo(this.canvas, {
      targetPosition: { x: dropX - canvasBox.x, y: dropY - canvasBox.y }
    });

    // Wait for modal to appear
    await this.nodeConfigModal.waitFor({ state: 'visible', timeout: 5000 });
  }

  /**
   * Fill the node configuration modal.
   */
  async fillNodeConfig(config: Partial<NodeConfig>): Promise<void> {
    if (config.name) {
      await this.modalNameInput.clear();
      await this.modalNameInput.fill(config.name);
    }

    if (config.description) {
      await this.modalDescriptionInput.clear();
      await this.modalDescriptionInput.fill(config.description);
    }

    // Add more fields as needed based on node type
    if (config.question) {
      const questionInput = this.page.locator('.mud-dialog input[name="question"]');
      await questionInput.clear();
      await questionInput.fill(config.question);
    }

    if (config.action) {
      const actionInput = this.page.locator('.mud-dialog select[name="action"]');
      await actionInput.selectOption(config.action);
    }
  }

  /**
   * Submit the node configuration modal.
   */
  async submitNodeConfig(): Promise<void> {
    await this.modalSubmitButton.click();
    await this.nodeConfigModal.waitFor({ state: 'hidden', timeout: 5000 });
  }

  /**
   * Cancel the node configuration modal.
   */
  async cancelNodeConfig(): Promise<void> {
    await this.modalCancelButton.click();
    await this.nodeConfigModal.waitFor({ state: 'hidden', timeout: 5000 });
  }

  /**
   * Complete node creation: drag, fill modal, submit.
   */
  async createNode(nodeType: string, config: Partial<NodeConfig>, position?: { x: number; y: number }): Promise<void> {
    await this.dragNodeToCanvas(nodeType, position);
    await this.fillNodeConfig(config);
    await this.submitNodeConfig();
  }

  // ─── Graph Construction Actions ────────────────────────────────────────────

  /**
   * Connect two nodes by dragging from output port to input port.
   */
  async connectNodes(fromNodeId: string, toNodeId: string, portType?: 'yes' | 'no'): Promise<void> {
    const fromPort = portType
      ? this.page.locator(`[data-node-id="${fromNodeId}"] .${portType}-port, [data-node-id="${fromNodeId}"] .output-port.${portType}`)
      : this.page.locator(`[data-node-id="${fromNodeId}"] .output-port`).first();

    const toPort = this.page.locator(`[data-node-id="${toNodeId}"] .input-port`).first();

    await fromPort.waitFor({ state: 'visible' });
    await toPort.waitFor({ state: 'visible' });

    // Drag from output port to input port
    await fromPort.dragTo(toPort);
  }

  // ─── Execution Actions ─────────────────────────────────────────────────────

  /**
   * Execute the template.
   */
  async executeTemplate(): Promise<void> {
    await this.executeButton.click();
  }

  /**
   * Handle user input modal for decision nodes.
   */
  async answerDecision(answer: 'yes' | 'no'): Promise<void> {
    await this.userInputModal.waitFor({ state: 'visible', timeout: 10000 });

    if (answer === 'yes') {
      await this.userInputYesButton.click();
    } else {
      await this.userInputNoButton.click();
    }

    await this.userInputModal.waitFor({ state: 'hidden', timeout: 5000 });
  }

  // ─── Assertions ───────────────────────────────────────────────────────────

  /**
   * Assert that a node exists on the canvas.
   */
  async assertNodeExists(nodeId: string): Promise<void> {
    const node = this.page.locator(`[data-node-id="${nodeId}"]`);
    await expect(node).toBeVisible();
  }

  /**
   * Assert that a specific number of nodes exist.
   */
  async assertNodeCount(expectedCount: number): Promise<void> {
    const nodes = this.page.locator('[data-node-id]');
    await expect(nodes).toHaveCount(expectedCount);
  }

  /**
   * Assert that an edge exists between two nodes.
   */
  async assertEdgeExists(fromNodeId: string, toNodeId: string): Promise<void> {
    // Look for SVG path or line connecting the nodes
    const edge = this.svgLayer.locator(`[data-from="${fromNodeId}"][data-to="${toNodeId}"], path[data-from="${fromNodeId}"][data-to="${toNodeId}"]`);
    await expect(edge).toBeVisible();
  }

  /**
   * Assert that the modal is visible.
   */
  async assertModalVisible(): Promise<void> {
    await expect(this.nodeConfigModal).toBeVisible();
  }

  /**
   * Assert that the modal is hidden.
   */
  async assertModalHidden(): Promise<void> {
    await expect(this.nodeConfigModal).toBeHidden();
  }

  /**
   * Assert that validation errors are visible in the modal.
   */
  async assertModalErrorsVisible(): Promise<void> {
    await expect(this.modalErrors).toBeVisible();
  }

  /**
   * Assert that execution completed successfully.
   */
  async assertExecutionSuccess(expectedPath: string[]): Promise<void> {
    // Check execution log contains the expected node sequence
    for (const nodeName of expectedPath) {
      await expect(this.executionLog).toContainText(nodeName);
    }
  }

  /**
   * Assert that an execution error occurred.
   */
  async assertExecutionError(expectedError: string): Promise<void> {
    await expect(this.executionErrors).toContainText(expectedError);
  }

  /**
   * Get the data-node-id of a node by its name.
   */
  async getNodeIdByName(name: string): Promise<string> {
    const node = this.page.locator(`[data-node-id]`).filter({ hasText: name });
    const nodeId = await node.getAttribute('data-node-id');
    if (!nodeId) throw new Error(`Node with name "${name}" not found`);
    return nodeId;
  }

  /**
   * Wait for the canvas to be ready (no loading states).
   */
  async waitForCanvasReady(): Promise<void> {
    await this.canvas.waitFor({ state: 'visible' });
    // Wait for any loading indicators to disappear
    await this.page.locator('.loading, .spinner').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  }
}