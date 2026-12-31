/** The page or paragraph in the middle of the screen, and how much of it is above. */
interface Anchor {
	element: HTMLElement;
	above: number;
	height: number;
	scale: string;
	/** Distance from the element to the middle, when none is there. */
	past: number;
}

/**
 * Keeps what is being read in the middle of the screen whatever changes the
 * layout: zoom, rotation, images or sizes that arrive late, text settings.
 *
 * It works in the ResizeObserver step of a frame, before any
 * IntersectionObserver, so a page that only passed by is never reported.
 */
export class ReadingPosition {
	private anchor: Anchor | null = null;
	/** Page the reader was sent to, until a scroll by hand. */
	private jump: { pageIndex: number; scrollY: number } | null = null;
	private scrollY = 0;
	private scrollHeight = 0;
	private layout = '';
	private viewportWidth = 0;
	private observer = new ResizeObserver(() => this.sync());

	/** `elements` are the pages or the paragraphs, from top to bottom. */
	constructor(
		private host: HTMLElement,
		private elements: () => HTMLElement[],
		private scrollToPage?: (pageIndex: number) => void,
		private onLayoutChange?: () => void,
		private onReaderMove?: () => void,
	) {
		// The browser would move the page too, only in some cases and not in Safari.
		document.documentElement.style.overflowAnchor = 'none';
		window.addEventListener('scroll', this.sync, {
			capture: true,
			passive: true,
		});
		window.addEventListener('resize', this.sync);
		this.observer.observe(host);
	}

	destroy() {
		document.documentElement.style.overflowAnchor = '';
		window.removeEventListener('scroll', this.sync, { capture: true });
		window.removeEventListener('resize', this.sync);
		this.observer.disconnect();
	}

	/** Call it after the code scrolls, with the page if there is one. */
	jumped(pageIndex?: number) {
		this.jump =
			pageIndex === undefined
				? null
				: { pageIndex, scrollY: window.scrollY };
		this.record();
	}

	/** Forgets the position, for when other content takes the place. */
	reset() {
		this.anchor = null;
		this.jump = null;
	}

	/** Also call it before measuring the layout outside a frame, as in a timer. */
	readonly sync = () => {
		if (this.currentLayout() !== this.layout) {
			// The top of the chapter stays the top.
			if (
				this.anchor?.element.isConnected &&
				this.scrollY > 0 &&
				window.scrollY > 0
			) {
				this.restore(this.anchor);
			}
			this.onLayoutChange?.();
		} else if (
			window.scrollY !== this.scrollY &&
			window.scrollY > 0 &&
			!this.isMovedByBrowser()
		) {
			// The scrolls made here and the jumps are already recorded. The code
			// also goes to the top, to open a chapter, and nothing is read there.
			this.onReaderMove?.();
		}
		this.record();
	};

	/**
	 * Whether the scroll may come from what changed around the reader: the rest
	 * of the page, or a taller window, which has less to scroll.
	 */
	private isMovedByBrowser(): boolean {
		const { scrollHeight } = document.documentElement;
		// The real limit has a fraction that these sizes do not.
		const isPastEnd = this.scrollY >= scrollHeight - window.innerHeight + 1;
		return isPastEnd || scrollHeight !== this.scrollHeight;
	}

	private restore(anchor: Anchor) {
		const maxScroll =
			document.documentElement.scrollHeight - window.innerHeight;
		// In these cases it was the browser that scrolled, not the reader.
		const movedByBrowser =
			this.viewportWidth !== window.innerWidth ||
			this.scrollY > maxScroll;
		const scrolled = movedByBrowser ? 0 : window.scrollY - this.scrollY;

		if (this.jump && this.scrollToPage && Math.abs(scrolled) < 1) {
			this.scrollToPage(this.jump.pageIndex);
			return;
		}
		const { top, height } = anchor.element.getBoundingClientRect();
		// Zoom, width and typography scale all the content. A height that changes
		// alone is an image or a size that arrived: the top is what stands still.
		const above =
			anchor.scale === this.scaleOf(anchor.element)
				? Math.min(anchor.above, Math.max(0, height - 1))
				: (anchor.above / anchor.height) * height;
		window.scrollBy({
			top: top + above + anchor.past - window.innerHeight / 2 + scrolled,
			behavior: 'instant',
		});
	}

	private record() {
		this.scrollY = window.scrollY;
		this.scrollHeight = document.documentElement.scrollHeight;
		this.layout = this.currentLayout();
		this.viewportWidth = window.innerWidth;
		if (this.jump?.scrollY !== this.scrollY) this.jump = null;

		const middle = window.innerHeight / 2;
		const element = this.elementAt(middle);
		if (!element) {
			this.anchor = null;
			return;
		}
		const { top, bottom, height } = element.getBoundingClientRect();
		const inside = Math.min(bottom, Math.max(top, middle));
		this.anchor = {
			element,
			above: inside - top,
			height: height || 1,
			scale: this.scaleOf(element),
			past: middle - inside,
		};
	}

	private scaleOf(element: HTMLElement): string {
		const { font, letterSpacing, wordSpacing } = getComputedStyle(element);
		const { width } = element.getBoundingClientRect();
		return `${width} ${font} ${letterSpacing} ${wordSpacing}`;
	}

	/** The first element that ends below `y`, or the last one. */
	private elementAt(y: number): HTMLElement | undefined {
		const elements = this.elements();
		let low = 0;
		let high = elements.length - 1;
		while (low < high) {
			const half = (low + high) >> 1;
			if (elements[half].getBoundingClientRect().bottom > y) high = half;
			else low = half + 1;
		}
		return elements[low];
	}

	private currentLayout(): string {
		const { width, height } = this.host.getBoundingClientRect();
		return `${width} ${height} ${window.innerWidth}`;
	}
}
