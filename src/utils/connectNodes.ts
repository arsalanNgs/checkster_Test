import { Page, Locator } from '@playwright/test';

/**
 * Drag a connection wire between two diagram-node ports.
 *
 * The Templates editor draws wires by tracking pointer/mouse drags from a
 * source `.diagram-port` (typically `.right` / output side) onto a target
 * `.diagram-port` (typically `.left` / input side). Like the widget-library
 * drag, the underlying handlers are pointer-event based and ignore single
 * dragstart/drop pairs — we drive `page.mouse` step-by-step so the canvas
 * sees a continuous wire being pulled across.
 *
 * A successful connection is rendered as `g.diagram-link.attached` inside
 * the canvas SVG. Use `getEdgeCount()` on TemplatesPage to assert it.
 */
export async function connectPorts(
  page: Page,
  sourcePort: Locator,
  targetPort: Locator,
  opts: { steps?: number } = {}
): Promise<void> {
  const sBox = await sourcePort.boundingBox();
  const tBox = await targetPort.boundingBox();
  if (!sBox || !tBox) {
    throw new Error('connectPorts: source or target port has no bounding box');
  }

  const sx = sBox.x + sBox.width / 2;
  const sy = sBox.y + sBox.height / 2;
  const tx = tBox.x + tBox.width / 2;
  const ty = tBox.y + tBox.height / 2;

  await page.mouse.move(sx, sy);
  await page.mouse.down();
  // A few small moves first so the canvas registers the drag-start.
  await page.mouse.move(sx + 4, sy + 4, { steps: 6 });
  // Long arc to the target port so dragover hit-tests fire continuously.
  await page.mouse.move(tx, ty, { steps: opts.steps ?? 40 });
  // Dwell on the target port so the drop hit-test resolves before mouseup.
  await page.mouse.move(tx, ty, { steps: 5 });
  await page.mouse.up();
}
