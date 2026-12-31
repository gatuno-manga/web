/** A page the reader was sent to, and the scroll position it gave. */
export interface PageJump {
	pageIndex: number;
	scrollY: number;
}

/**
 * Call it before the pages change height. The function it returns, called
 * after the change and before the next frame, puts back what was being read:
 * the page the reader was sent to or, after a scroll by hand, the same part of
 * the page in the middle of the screen.
 */
export function holdReadingPosition(
	pages: HTMLElement[],
	lastJump: PageJump | null,
	scrollToPage: (pageIndex: number) => void,
): () => void {
	const middle = window.innerHeight / 2;
	const read =
		pages.find((page) => page.getBoundingClientRect().bottom > middle) ??
		pages.at(-1);
	const before = read?.getBoundingClientRect();
	if (!read || !before?.height) return () => {};

	const isAtTop = window.scrollY === 0;
	const hasStayed = lastJump?.scrollY === window.scrollY;

	return () => {
		if (isAtTop) {
			window.scrollTo({ top: 0, behavior: 'instant' });
			return;
		}
		if (lastJump && hasStayed) {
			scrollToPage(lastJump.pageIndex);
			return;
		}
		const inPage = Math.min(before.bottom, Math.max(before.top, middle));
		const readPart = (inPage - before.top) / before.height;
		const after = read.getBoundingClientRect();
		window.scrollBy({
			top: after.top + readPart * after.height - inPage,
			behavior: 'instant',
		});
	};
}
