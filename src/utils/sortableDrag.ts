import { Locator, Page } from '@playwright/test';

/**
 * Drag-and-drop for SortableJS in fallback mode (the Templates editor).
 *
 * Why a custom helper:
 *   The Templates editor uses SortableJS 1.15 with `forceFallback: true`,
 *   `supportPointer: true`, `touchStartThreshold: 1`. The library listens for
 *   `pointerdown` on the source and `pointermove`/`pointerup` on the document.
 *   Playwright's `locator.dragTo()` fires HTML5 dragstart/drop events plus a
 *   single mousemove — SortableJS in fallback mode never sees the threshold
 *   crossed, so the drag never starts.
 *
 *   This helper drives `page.mouse` step-by-step so SortableJS sees:
 *     1. mousedown on the source
 *     2. multiple intermediate mousemoves (trips touchStartThreshold)
 *     3. mousemoves over the target's drop region
 *     4. mouseup over the target
 *
 *   Playwright's mouse events are dispatched as real (trusted) input, which
 *   SortableJS treats identically to user input.
 */
export async function sortableDrag(
  page: Page,
  source: Locator,
  target: { x: number; y: number },
  opts: { stepsToTarget?: number } = {}
): Promise<void> {
  const box = await source.boundingBox();
  if (!box) throw new Error('sortableDrag: source has no bounding box (not visible?)');

  const sx = box.x + box.width / 2;
  const sy = box.y + box.height / 2;

  await page.mouse.move(sx, sy);
  await page.mouse.down();

  // Move past SortableJS's touchStartThreshold (1px) before heading to target.
  // A few small moves let the library register the drag-start cleanly.
  await page.mouse.move(sx + 5, sy + 5, { steps: 5 });

  // Move to the drop coordinate in many steps so dragover-equivalent
  // handlers fire repeatedly along the path.
  await page.mouse.move(target.x, target.y, { steps: opts.stepsToTarget ?? 25 });

  // Hover briefly so the destination Sortable's hit-test settles.
  await page.mouse.move(target.x + 1, target.y + 1, { steps: 3 });

  await page.mouse.up();
}
