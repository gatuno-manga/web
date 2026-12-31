import { isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	effect,
	inject,
	input,
	NgZone,
	OnChanges,
	OnDestroy,
	OnInit,
	output,
	PLATFORM_ID,
	SimpleChanges,
	signal,
	viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { HighlightService } from '@features/reading/services/highlight.service';
import {
	countWords,
	readingMinutes,
} from '@features/reading/utils/reading-time';
import { SettingsService } from '@features/user/services/settings.service';
import { ContentFormat } from '@models/book.models';
import { MarkdownComponent, provideMarkdown } from 'ngx-markdown';
import { fromEvent } from 'rxjs';
import { throttleTime } from 'rxjs/operators';

export interface TextProgressEvent {
	pageIndex: number;
	totalPages: number;
	scrollPercentage: number;
}

// Constants for virtual page calculation
const WORDS_PER_PAGE = 300;
const MAX_FONT_WAIT = 400;

@Component({
	selector: 'app-text-reader',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [MarkdownComponent],
	providers: [provideMarkdown()],
	templateUrl: './text-reader.component.html',
	styleUrl: './text-reader.component.scss',
})
export class TextReaderComponent implements OnInit, OnChanges, OnDestroy {
	content = input('');
	format = input<ContentFormat>('markdown');
	title = input('');
	/** Such as "Capítulo 12". */
	chapterLabel = input('');
	languageCode = input<string>();
	/**
	 * For a section of a longer book: the part it is in, or '' outside of any.
	 * Null when the content is a whole chapter.
	 */
	part = input<string | null>(null);
	progressChange = output<TextProgressEvent>();
	dyslexiaModeOff = output<void>();

	contentRef = viewChild<ElementRef>('contentRef');
	private rulerRef = viewChild<ElementRef<HTMLElement>>('ruler');

	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);
	private settingsService = inject(SettingsService);
	private highlightService = inject(HighlightService);
	private sanitizer = inject(DomSanitizer);
	private ngZone = inject(NgZone);
	private intersectionObserver: IntersectionObserver | null = null;

	settings = toSignal(this.settingsService.settings$, {
		initialValue: this.settingsService.getSettings(),
	});

	safeContent = signal<SafeHtml>('');

	private styleSnapshot = computed(() => {
		const currentSettings = this.settings();
		return {
			'font-size':
				currentSettings.fontSize != null
					? `${currentSettings.fontSize}px`
					: null,
			'font-family': currentSettings.fontFamily ?? null,
			'line-height':
				currentSettings.lineHeight != null
					? `${currentSettings.lineHeight}`
					: null,
			'letter-spacing':
				currentSettings.letterSpacing != null
					? `${currentSettings.letterSpacing}px`
					: null,
			'word-spacing':
				currentSettings.wordSpacing != null
					? `${currentSettings.wordSpacing}px`
					: null,
			'text-align': currentSettings.textAlign ?? null,
		};
	});

	protected fontReady = signal(false);
	private lateFont = signal<string | null>(null);
	protected fontFamily = computed(() => {
		const chosen = this.settings().fontFamily;
		return chosen && chosen === this.lateFont()
			? chosen.split(',').at(-1)?.trim()
			: chosen;
	});
	private wordCount = signal(0);
	protected minutes = computed(() => readingMinutes(this.wordCount()));
	private virtualPages = signal(1);
	private lastReportedPage = 0;
	private rulerY = 200;

	constructor() {
		effect(() => {
			if (this.rulerRef()) this.placeRuler();
		});
	}

	// Keep compatibility with stale/cached templates that still call textStyle().
	textStyle(): Record<string, string | null> {
		return this.styleSnapshot();
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['content'] || changes['format']) {
			this.updateSafeContent();
			this.calculateWordCount();
		}
	}

	ngOnInit() {
		this.updateSafeContent();
		this.calculateWordCount();

		if (isPlatformBrowser(this.platformId)) {
			void this.waitForFont();
			this.setupScrollListener();
			this.setupSelectionListener();
			this.setupRulerListeners();
			setTimeout(() => this.setupIntersectionObserver(), 500);
		}
	}

	/**
	 * Text that changes font under the reader's eyes moves every line, so a
	 * font that misses the wait is only used from the next chapter on.
	 */
	private async waitForFont() {
		const fontFamily = this.settings().fontFamily ?? 'serif';
		const timeout = new Promise<boolean>((resolve) =>
			setTimeout(() => resolve(false), MAX_FONT_WAIT),
		);
		const loading = Promise.all([
			document.fonts.load(`1em ${fontFamily}`),
			document.fonts.load(`italic 1em ${fontFamily}`),
		]).then(
			() => true,
			() => true,
		);
		if (!(await Promise.race([loading, timeout]))) {
			this.lateFont.set(fontFamily);
		}
		this.fontReady.set(true);
	}

	private updateSafeContent() {
		if (this.format() === 'html' && this.content()) {
			this.safeContent.set(
				this.sanitizer.bypassSecurityTrustHtml(this.content()),
			);
		} else {
			this.safeContent.set('');
		}
	}

	ngOnDestroy() {
		if (this.intersectionObserver) {
			this.intersectionObserver.disconnect();
		}
	}

	private calculateWordCount() {
		const words = countWords(this.content());
		this.wordCount.set(words);
		this.virtualPages.set(Math.max(1, Math.ceil(words / WORDS_PER_PAGE)));
	}

	private setupScrollListener() {
		this.ngZone.runOutsideAngular(() => {
			fromEvent(window, 'scroll', { capture: true })
				.pipe(
					throttleTime(20, undefined, {
						leading: true,
						trailing: true,
					}),
					takeUntilDestroyed(this.destroyRef),
				)
				.subscribe(() => this.onScroll());
		});
	}

	private setupSelectionListener() {
		fromEvent(document, 'selectionchange')
			.pipe(
				throttleTime(200, undefined, { leading: true, trailing: true }),
				takeUntilDestroyed(this.destroyRef),
			)
			.subscribe(() => {
				const ranges = this.highlightService.getSelectionRanges();
				if (ranges.length > 0) {
					this.highlightService.createHighlight(
						'reading-selection',
						ranges,
					);
				}
			});
	}

	private setupRulerListeners() {
		this.ngZone.runOutsideAngular(() => {
			for (const type of ['pointermove', 'pointerdown'] as const) {
				fromEvent<PointerEvent>(window, type)
					.pipe(
						throttleTime(16, undefined, {
							leading: true,
							trailing: true,
						}),
						takeUntilDestroyed(this.destroyRef),
					)
					.subscribe((event) => {
						if (!this.settings().readingRuler) return;
						this.rulerY = event.clientY;
						this.placeRuler(event.clientX);
					});
			}
		});
	}

	/** Moves the reading ruler by whole lines, scrolling the text near the edges of the screen. */
	moveRuler(lines: number) {
		const { fontSize = 18, lineHeight = 1.8 } = this.settings();
		const distance = lines * fontSize * lineHeight;
		const target = this.rulerY + distance;
		if (
			target < window.innerHeight * 0.2 ||
			target > window.innerHeight * 0.7
		) {
			window.scrollBy({ top: distance, behavior: 'instant' });
		} else {
			this.rulerY = target;
		}
		this.placeRuler();
	}

	private placeRuler(x?: number) {
		const ruler = this.rulerRef()?.nativeElement;
		const area = ruler?.parentElement;
		if (!ruler || !area) return;

		const rect = area.getBoundingClientRect();
		const line = this.lineAt(x ?? rect.left + rect.width / 3);
		const center = line ? line.top + line.height / 2 : this.rulerY;
		const top = center - rect.top - ruler.offsetHeight / 2;
		ruler.style.transform = `translateY(${Math.round(top)}px)`;
	}

	private lineAt(x: number): DOMRect | undefined {
		// Older Safari only has the second function.
		const position = document.caretPositionFromPoint?.(x, this.rulerY);
		const range = document.caretRangeFromPoint?.(x, this.rulerY);
		const node = position?.offsetNode ?? range?.startContainer;
		const offset = position?.offset ?? range?.startOffset ?? 0;
		if (
			!(node instanceof Text) ||
			!this.contentRef()?.nativeElement.contains(node)
		) {
			return undefined;
		}

		const letter = document.createRange();
		letter.setStart(node, Math.max(0, Math.min(offset, node.length - 1)));
		letter.setEnd(node, Math.min(node.length, letter.startOffset + 1));
		return letter.getClientRects()[0];
	}

	private setupIntersectionObserver() {
		if (!isPlatformBrowser(this.platformId)) return;

		const container = this.contentRef()?.nativeElement;
		if (!container) return;

		const elements = container.querySelectorAll(
			'p, h1, h2, h3, h4, h5, h6, li, pre',
		);
		if (elements.length === 0) return;

		const options = {
			root: null,
			rootMargin: '-10% 0px -10% 0px',
			threshold: 0.1,
		};

		this.intersectionObserver = new IntersectionObserver((entries) => {
			let bestEntry: IntersectionObserverEntry | null = null;

			for (const entry of entries) {
				if (entry.isIntersecting) {
					if (
						!bestEntry ||
						entry.intersectionRatio > bestEntry.intersectionRatio
					) {
						bestEntry = entry;
					}
				}
			}

			if (bestEntry) {
				// No logic needed here yet, just identifying best entry
			}
		}, options);

		for (const el of Array.from(elements) as Element[]) {
			this.intersectionObserver?.observe(el);
		}
	}

	private onScroll() {
		const container = this.contentRef()?.nativeElement;
		if (!container || !isPlatformBrowser(this.platformId)) return;

		if (this.settings().readingRuler) this.placeRuler();
		const rect = container.getBoundingClientRect();
		const containerHeight = rect.height;
		const windowHeight = window.innerHeight;

		const scrollOffset = -rect.top;
		const maxScroll = containerHeight - windowHeight;

		if (maxScroll <= 0) {
			this.emitProgress(100);
			return;
		}

		const scrollPercentage = Math.max(
			0,
			Math.min(100, (scrollOffset / maxScroll) * 100),
		);
		this.emitProgress(scrollPercentage);
	}

	private emitProgress(scrollPercentage: number) {
		const currentPage =
			Math.floor((scrollPercentage / 100) * this.virtualPages()) + 1;
		const clampedPage = Math.min(
			Math.max(1, currentPage),
			this.virtualPages(),
		);

		// Emit when page changes (any direction) or progress significantly changes (for visual smoothness)
		if (
			clampedPage !== this.lastReportedPage ||
			Math.abs(
				scrollPercentage -
					(this.lastReportedPage / this.virtualPages()) * 100,
			) > 1
		) {
			this.lastReportedPage = clampedPage;
			this.progressChange.emit({
				pageIndex: clampedPage - 1, // 0-indexed for backend compatibility
				totalPages: this.virtualPages(),
				scrollPercentage,
			});
		}
	}

	scrollToPercentage(percentage: number) {
		if (!isPlatformBrowser(this.platformId)) return;

		const container = this.contentRef()?.nativeElement;
		if (!container) return;

		const rect = container.getBoundingClientRect();
		const scrollTop =
			window.scrollY || document.documentElement.scrollTop || 0;
		const containerTop = rect.top + scrollTop;
		const containerHeight = rect.height;
		const windowHeight = window.innerHeight;

		const maxScroll = containerHeight - windowHeight;
		const targetScrollInside = (percentage / 100) * maxScroll;

		window.scrollTo({
			top: containerTop + targetScrollInside,
			behavior: 'auto',
		});
	}

	scrollToPage(pageIndex: number) {
		const percentage = (pageIndex / this.virtualPages()) * 100;
		this.scrollToPercentage(percentage);
	}

	getVirtualPages(): number {
		return this.virtualPages();
	}

	resetProgress() {
		this.lastReportedPage = 0;
	}
}
