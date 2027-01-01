/** Leaves most of a 16ms frame to the rest of the page. */
const FRAME_BUDGET_MS = 4;

const waiting = new Set<() => void>();
let isScheduled = false;

function paintSome() {
	const start = performance.now();
	for (const paint of waiting) {
		waiting.delete(paint);
		paint();
		if (performance.now() - start >= FRAME_BUDGET_MS) break;
	}
	isScheduled = waiting.size > 0;
	if (isScheduled) requestAnimationFrame(paintSome);
}

/**
 * Paints in one of the next frames. The cards of a page arrive together, and
 * painting all of them at once would freeze the scroll. Returns how to give up.
 */
export function queuePaint(paint: () => void): () => void {
	waiting.add(paint);
	if (!isScheduled) {
		isScheduled = true;
		requestAnimationFrame(paintSome);
	}
	return () => waiting.delete(paint);
}
