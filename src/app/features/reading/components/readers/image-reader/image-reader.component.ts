import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
	AfterViewInit,
	ChangeDetectionStrategy,
	ChangeDetectorRef,
	Component,
	DestroyRef,
	ElementRef,
	effect,
	inject,
	input,
	NgZone,
	OnDestroy,
	OnInit,
	output,
	PLATFORM_ID,
	QueryList,
	TemplateRef,
	ViewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ReadingPosition } from '@features/reading/utils/reading-position';
import { SettingsService } from '@features/user/services/settings.service';
import { ImageMetadata, Page } from '@models/book.models';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';
import { fromEvent } from 'rxjs';
import { throttleTime } from 'rxjs/operators';

export interface ReadingProgressEvent {
	pageIndex: number;
	totalPages: number;
	scrollPercentage?: number;
}

export interface ContextMenuEvent {
	event: MouseEvent;
	page: Page;
	index: number;
}

@Component({
	selector: 'app-image-reader',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	templateUrl: './image-reader.component.html',
	styleUrl: './image-reader.component.scss',
	imports: [CommonModule, BlurhashComponent, ImageFallbackDirective],
})
export class ImageReaderComponent implements OnInit, AfterViewInit, OnDestroy {
	pages = input<(Page & { blurHash?: string })[]>([]);
	showPageNumbers = input(false);
	bookBlurHash = input<string>();
	bookDominantColor = input<string>();
	bookMetadata = input<ImageMetadata>();
	isBlurred = input(false);
	/** Shown inside each page that the offline copy lacks. */
	missingPageAction = input<TemplateRef<unknown>>();
	progressChange = output<ReadingProgressEvent>();
	contextMenu = output<ContextMenuEvent>();
	/** The reader scrolled, as opposed to a change of layout or a jump. */
	readerMove = output<void>();

	constructor() {
		effect(() => {
			const pages = this.pages();
			const shown = this.shownPages;
			this.shownPages = pages;
			// Only missing pages arrived: the reader stays where it is.
			if (
				shown.length === pages.length &&
				shown.every((page, i) => page.missing || page === pages[i])
			) {
				return;
			}
			this.loadedPages.clear();
			this.loadedRatios.clear();
			this.position?.reset();
			this.currentPageIndex = 0;
			this.maxReadPageIndex = 0;
			this.shouldLoadPages.clear();
			this.cdr.markForCheck();
			// The page elements are reused, so nothing else would observe them again.
			if (this.pageRefs?.length) {
				setTimeout(() => this.setupIntersectionObserver(), 100);
			}
		});
	}

	@ViewChildren('pageRef') pageRefs!: QueryList<ElementRef>;
	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);
	private settingsService = inject(SettingsService);
	private cdr = inject(ChangeDetectorRef);
	private ngZone = inject(NgZone);
	private elRef = inject(ElementRef);

	private intersectionObserver: IntersectionObserver | null = null;
	private lazyLoadObserver: IntersectionObserver | null = null;
	private maxReadPageIndex = 0;
	private currentPageIndex = 0;
	private position: ReadingPosition | null = null;
	private shownPages: Page[] = [];

	settings = toSignal(this.settingsService.settings$, {
		initialValue: this.settingsService.getSettings(),
	});

	loadedPages = new Set<number>();
	/** Kept after an image is released, when nothing else holds the height. */
	private loadedRatios = new Map<number, string>();
	shouldLoadPages = new Set<number>();

	onImageLoad(index: number, image: HTMLImageElement) {
		this.loadedRatios.set(
			index,
			`${image.naturalWidth} / ${image.naturalHeight}`,
		);
		this.loadedPages.add(index);
		this.cdr.markForCheck();
	}

	ngOnInit() {
		if (isPlatformBrowser(this.platformId)) {
			this.setupScrollListener();
		}
	}

	private setupScrollListener() {
		this.ngZone.runOutsideAngular(() => {
			this.position = new ReadingPosition(
				this.elRef.nativeElement,
				() => this.pageRefs?.map((page) => page.nativeElement) ?? [],
				(pageIndex) => this.scrollToPage(pageIndex),
				undefined,
				() => this.readerMove.emit(),
			);
			fromEvent(window, 'scroll', { capture: true })
				.pipe(
					throttleTime(100, undefined, {
						leading: true,
						trailing: true,
					}),
					takeUntilDestroyed(this.destroyRef),
				)
				.subscribe(() => {
					this.position?.sync();
					const scrollTop =
						window.scrollY || document.documentElement.scrollTop;
					const windowHeight = window.innerHeight;
					const documentHeight =
						document.documentElement.scrollHeight;
					const maxScroll = documentHeight - windowHeight;

					if (maxScroll > 0) {
						const scrollPercentage = Math.max(
							0,
							Math.min(100, (scrollTop / maxScroll) * 100),
						);
						this.progressChange.emit({
							pageIndex: this.currentPageIndex,
							totalPages: this.pages().length,
							scrollPercentage,
						});
					} else {
						this.progressChange.emit({
							pageIndex: this.currentPageIndex,
							totalPages: this.pages().length,
							scrollPercentage: 100,
						});
					}
				});
		});
	}

	ngAfterViewInit() {
		if (!isPlatformBrowser(this.platformId)) return;

		this.pageRefs.changes
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe((refs: QueryList<ElementRef>) => {
				if (refs.length > 0) {
					setTimeout(() => this.setupIntersectionObserver(), 100);
				}
			});

		// Initial setup if pages already exist
		if (this.pageRefs.length > 0) {
			setTimeout(() => this.setupIntersectionObserver(), 100);
		}
	}

	ngOnDestroy() {
		this.position?.destroy();
		this.intersectionObserver?.disconnect();
		this.lazyLoadObserver?.disconnect();
	}

	private setupIntersectionObserver() {
		if (this.destroyRef.destroyed) return;

		if (this.intersectionObserver) {
			this.intersectionObserver.disconnect();
		}
		if (this.lazyLoadObserver) {
			this.lazyLoadObserver.disconnect();
		}

		if (!isPlatformBrowser(this.platformId)) return;

		// Only the page that crosses the middle of the screen is being read.
		const options = {
			root: null,
			rootMargin: '-50% 0px',
			threshold: 0,
		};

		this.intersectionObserver = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting) {
					const index = Number.parseInt(
						entry.target.getAttribute('data-index') || '0',
						10,
					);

					if (index > this.maxReadPageIndex) {
						this.maxReadPageIndex = index;
					}
					// After a jump, the scroll event came before the new page was known.
					if (index !== this.currentPageIndex) {
						this.currentPageIndex = index;
						this.progressChange.emit({
							pageIndex: index,
							totalPages: this.pages().length,
						});
					}
				}
			}
			this.handleJumpPastEnd();
		}, options);

		this.lazyLoadObserver = new IntersectionObserver(
			(entries) => {
				let hasChanges = false;
				for (const entry of entries) {
					const index = Number.parseInt(
						entry.target.getAttribute('data-index') || '0',
						10,
					);
					if (entry.isIntersecting) {
						if (!this.shouldLoadPages.has(index)) {
							this.shouldLoadPages.add(index);
							hasChanges = true;
						}
					} else {
						// Se saiu da margem de segurança (2 telas pra cima ou pra baixo), descarregamos a imagem
						if (this.shouldLoadPages.has(index)) {
							this.shouldLoadPages.delete(index);
							hasChanges = true;
						}
					}
				}
				if (hasChanges) {
					this.cdr.markForCheck();
				}
			},
			{ rootMargin: '200% 0px' },
		);

		for (const el of this.pageRefs) {
			this.intersectionObserver?.observe(el.nativeElement);
			this.lazyLoadObserver?.observe(el.nativeElement);
		}
	}

	/** A jump to the end of the document crosses no page on the way. */
	private handleJumpPastEnd() {
		const last = this.pageRefs.last?.nativeElement;
		if (!last) return;
		const { height, bottom } = last.getBoundingClientRect();
		if (height === 0 || bottom >= window.innerHeight / 2) return;

		const index = this.pages().length - 1;
		if (index === this.currentPageIndex) return;
		this.currentPageIndex = index;
		this.maxReadPageIndex = index;
		this.progressChange.emit({
			pageIndex: index,
			totalPages: this.pages().length,
		});
	}

	onContextMenu(event: MouseEvent, page: Page, index: number) {
		if (page.missing) return;
		event.preventDefault();
		this.contextMenu.emit({ event, page, index });
	}

	scrollToPage(pageIndex: number) {
		const page: HTMLElement | undefined =
			this.pageRefs.get(pageIndex)?.nativeElement;
		// A short page at the top would leave another one as the page being read.
		const isShort = !!page && page.offsetHeight < window.innerHeight / 2;
		page?.scrollIntoView({
			behavior: 'auto',
			block: isShort ? 'center' : 'start',
		});
		if (page) this.position?.jumped(pageIndex);
	}

	getPageRefs(): QueryList<ElementRef> {
		return this.pageRefs;
	}

	resetProgress() {
		this.maxReadPageIndex = 0;
	}

	getPageAspectRatio(page: Page, index: number): string {
		if (page.metadata?.width && page.metadata?.height) {
			return `${page.metadata.width} / ${page.metadata.height}`;
		}
		const loadedRatio = this.loadedRatios.get(index);
		if (loadedRatio) return loadedRatio;
		if (this.bookMetadata()?.width && this.bookMetadata()?.height) {
			return `${this.bookMetadata()?.width} / ${this.bookMetadata()?.height}`;
		}
		return '2 / 3';
	}

	getPageMinHeight(page: Page, index: number): string {
		if (page.metadata?.width && page.metadata?.height) {
			return 'auto';
		}
		if (this.loadedPages.has(index)) {
			return 'auto';
		}
		if (this.bookMetadata()?.height) {
			return 'auto';
		}
		return '600px';
	}
}
