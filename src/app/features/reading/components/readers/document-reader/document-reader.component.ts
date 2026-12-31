import { isPlatformBrowser, NgComponentOutlet } from '@angular/common';
import {
	AfterViewInit,
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	ElementRef,
	inject,
	input,
	NgZone,
	OnChanges,
	OnDestroy,
	OnInit,
	output,
	PLATFORM_ID,
	QueryList,
	SimpleChanges,
	signal,
	Type,
	ViewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ReadingPosition } from '@features/reading/utils/reading-position';
import { SettingsService } from '@features/user/services/settings.service';
import { DocumentFormat } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { PDFDocumentProxy } from 'ng2-pdf-viewer';
import { fromEvent } from 'rxjs';
import { throttleTime } from 'rxjs/operators';

export interface DocumentProgressEvent {
	pageIndex: number;
	totalPages: number;
	scrollPercentage?: number;
}

// Number of pages to load before and after the visible area
const PAGE_BUFFER = 3;
// Width / height of an A4 page, until the document tells its own
const DEFAULT_PAGE_RATIO = 210 / 297;

@Component({
	selector: 'app-document-reader',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [IconsComponent, NgComponentOutlet],
	templateUrl: './document-reader.component.html',
	styleUrl: './document-reader.component.scss',
})
export class DocumentReaderComponent
	implements OnInit, OnChanges, AfterViewInit, OnDestroy
{
	src = input('');
	format = input<DocumentFormat>('pdf');
	initialPage = input(1);
	showPageNumbers = input(false);
	/** Percentage of the column width. */
	zoom = input(100);
	pageChange = output<DocumentProgressEvent>();
	/** The reader scrolled, as opposed to a change of layout or a jump. */
	readerMove = output<void>();

	@ViewChildren('pageRef') pageRefs!: QueryList<ElementRef>;

	private elRef = inject(ElementRef);
	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);
	private contextMenuService = inject(ContextMenuService);
	private settingsService = inject(SettingsService);
	private ngZone = inject(NgZone);

	private intersectionObserver: IntersectionObserver | null = null;
	private maxReadPageIndex = 0;
	private scrollTimeout: ReturnType<typeof setTimeout> | null = null;
	private lastScrollPercentage = 0;
	private position: ReadingPosition | null = null;

	// Store the loaded document proxy to share among pages
	pdfDocument = signal<PDFDocumentProxy | null>(null);

	// Cache inputs to prevent unnecessary re-renders in OnPush
	private inputsCache = new Map<number, Record<string, unknown>>();

	probeInputs: Record<string, unknown> | undefined = undefined;

	currentPage = signal(1);
	totalPages = signal(1);
	pagesArray = signal<number[]>([]);
	visiblePages = signal<Set<number>>(new Set());
	isLoading = signal(true);
	loadError = signal<string | null>(null);
	pdfPageComponent = signal<Type<unknown> | null>(null);

	/** Width / height of each page; only the first one until all are measured. */
	private pageRatios = signal<number[]>([]);

	isBrowser = false;

	settings = toSignal(this.settingsService.settings$, {
		initialValue: this.settingsService.getSettings(),
	});

	get isPdfFormat(): boolean {
		return this.format() === 'pdf';
	}

	onScroll() {
		this.position?.sync();
		// Calculate gradual progress immediately for smoothness
		this.calculateGradualProgress();

		if (this.scrollTimeout) {
			clearTimeout(this.scrollTimeout);
		}
		this.scrollTimeout = setTimeout(() => this.updateVisiblePages(), 100);
	}

	private calculateGradualProgress() {
		if (!this.isBrowser || this.isLoading()) return;

		const container = this.elRef.nativeElement;
		const rect = container.getBoundingClientRect();
		const windowHeight = window.innerHeight;

		const scrollOffset = -rect.top;
		const totalHeight = rect.height;
		const maxScroll = totalHeight - windowHeight;

		if (maxScroll > 0) {
			const scrollPercentage = Math.max(
				0,
				Math.min(100, (scrollOffset / maxScroll) * 100),
			);

			// Emit progress and allow it to decrease
			if (Math.abs(scrollPercentage - this.lastScrollPercentage) > 0.1) {
				this.lastScrollPercentage = scrollPercentage;
				this.pageChange.emit({
					pageIndex: this.currentPage() - 1,
					totalPages: this.totalPages(),
					scrollPercentage,
				});
			}
		}
	}

	ngOnChanges(changes: SimpleChanges) {
		if (changes['zoom'] && !changes['zoom'].firstChange) {
			this.inputsCache.clear();
		}
		const { src: srcChange } = changes;
		if (srcChange) {
			this.inputsCache.clear();
			this.pdfDocument.set(null);
			this.pagesArray.set([]);
			this.pageRatios.set([]);
			this.position?.reset();
			this.visiblePages.set(new Set());
			this.isLoading.set(true);
			this.loadError.set(null);

			this.probeInputs = {
				src: this.src(),
				page: 1,
				onLoadComplete: (pdf: PDFDocumentProxy) =>
					this.onPdfLoaded(pdf),
				onError: (error: unknown) => this.onPdfError(error),
			};

			// Reset page index for new document
			if (!srcChange.firstChange) {
				this.currentPage.set(1);
			}
		}
	}

	ngOnInit() {
		this.isBrowser = isPlatformBrowser(this.platformId);

		if (this.isBrowser) {
			this.ngZone.runOutsideAngular(() => {
				this.position = new ReadingPosition(
					this.elRef.nativeElement,
					() =>
						this.pageRefs?.map((page) => page.nativeElement) ?? [],
					(pageIndex) => this.scrollToPage(pageIndex),
					() => this.updateVisiblePages(),
					() => this.readerMove.emit(),
				);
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

		if (this.initialPage() > 1) {
			this.currentPage.set(this.initialPage());
		}

		if (!this.probeInputs) {
			this.probeInputs = {
				src: this.src(),
				page: 1,
				onLoadComplete: (pdf: PDFDocumentProxy) =>
					this.onPdfLoaded(pdf),
				onError: (error: unknown) => this.onPdfError(error),
			};
		}

		// Load PDF component dynamically only in browser
		if (this.isBrowser && this.isPdfFormat) {
			this.loadPdfComponent();
		}
	}

	private async loadPdfComponent() {
		try {
			const { PdfPageComponent } = await import(
				'./pdf-page/pdf-page.component'
			);
			this.pdfPageComponent.set(PdfPageComponent);
		} catch (error) {
			console.error('Failed to load PDF component:', error);
			this.loadError.set('Erro ao carregar o visualizador de PDF');
			this.isLoading.set(false);
		}
	}

	isPageVisible(pageNum: number): boolean {
		return this.visiblePages().has(pageNum);
	}

	private updateVisiblePages() {
		if (!this.isBrowser || this.pagesArray().length === 0) return;

		const rects = (this.pageRefs?.toArray() ?? []).map((page) =>
			(page.nativeElement as HTMLElement).getBoundingClientRect(),
		);
		if (!rects[0]?.height) return;

		const lastIndex = rects.length - 1;
		const firstOnScreen = rects.findIndex(({ bottom }) => bottom > 0);
		const first = firstOnScreen === -1 ? lastIndex : firstOnScreen;
		let last = first;
		while (last < lastIndex && rects[last + 1].top < window.innerHeight) {
			last++;
		}

		const startPage = Math.max(1, first + 1 - PAGE_BUFFER);
		const endPage = Math.min(this.totalPages(), last + 1 + PAGE_BUFFER);

		const newVisiblePages = new Set<number>();
		for (let i = startPage; i <= endPage; i++) {
			newVisiblePages.add(i);
		}

		// Only update if changed
		const currentVisible = this.visiblePages();
		if (
			newVisiblePages.size !== currentVisible.size ||
			![...newVisiblePages].every((p) => currentVisible.has(p))
		) {
			this.visiblePages.set(newVisiblePages);
		}
	}

	createPdfPageInputs(pageNum: number) {
		if (this.inputsCache.has(pageNum)) {
			return this.inputsCache.get(pageNum);
		}

		const inputs = {
			src: this.pdfDocument() || this.src(),
			page: pageNum,
			zoom: this.zoom(),
		};

		this.inputsCache.set(pageNum, inputs);
		return inputs;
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

		if (this.pageRefs.length > 0) {
			setTimeout(() => this.setupIntersectionObserver(), 100);
		}
	}

	ngOnDestroy() {
		this.position?.destroy();
		if (this.scrollTimeout) clearTimeout(this.scrollTimeout);
		if (this.intersectionObserver) {
			this.intersectionObserver.disconnect();
		}
	}

	private setupIntersectionObserver() {
		if (this.destroyRef.destroyed) return;

		if (this.intersectionObserver) {
			this.intersectionObserver.disconnect();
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
				if (!entry.isIntersecting) {
					continue;
				}

				const index = Number.parseInt(
					entry.target.getAttribute('data-index') || '0',
					10,
				);

				this.currentPage.set(index + 1);
				this.emitProgress();

				if (index > this.maxReadPageIndex) {
					this.maxReadPageIndex = index;
				}
			}
			this.handleJumpPastEnd();
		}, options);

		for (const el of this.pageRefs.toArray()) {
			this.intersectionObserver?.observe(el.nativeElement);
		}
	}

	/** A jump to the end of the page crosses no PDF page on the way. */
	private handleJumpPastEnd() {
		const last = this.pageRefs.last?.nativeElement;
		if (!last || this.currentPage() === this.totalPages()) return;
		const { height, bottom } = last.getBoundingClientRect();
		if (height === 0 || bottom >= window.innerHeight / 2) return;

		this.currentPage.set(this.totalPages());
		this.maxReadPageIndex = this.totalPages() - 1;
		this.emitProgress();
	}

	onPdfLoaded(pdf: PDFDocumentProxy) {
		this.pdfDocument.set(pdf);
		this.totalPages.set(pdf.numPages);
		this.measurePages(pdf).catch(() => {
			// A guessed ratio only makes the scroll position less exact.
		});
		this.pagesArray.set(
			Array.from({ length: pdf.numPages }, (_, i) => i + 1),
		);
		this.isLoading.set(false);

		// Initialize visible pages based on initial page
		const startPage = Math.max(1, this.initialPage() - PAGE_BUFFER);
		const endPage = Math.min(
			pdf.numPages,
			this.initialPage() + PAGE_BUFFER,
		);
		const initialVisible = new Set<number>();
		for (let i = startPage; i <= endPage; i++) {
			initialVisible.add(i);
		}
		this.visiblePages.set(initialVisible);

		if (this.initialPage() > 1) {
			setTimeout(() => this.scrollToPage(this.initialPage() - 1), 100);
		}

		// Start updating visible pages
		setTimeout(() => this.updateVisiblePages(), 200);
		this.emitProgress();
	}

	private async measurePages(pdf: PDFDocumentProxy) {
		const measure = async (pageNum: number) => {
			const { width, height } = (await pdf.getPage(pageNum)).getViewport({
				scale: 1,
			});
			return width / height;
		};

		this.setPageRatios(pdf, [await measure(1)]);
		this.setPageRatios(
			pdf,
			await Promise.all(
				Array.from({ length: pdf.numPages }, (_, i) => measure(i + 1)),
			),
		);
	}

	private setPageRatios(pdf: PDFDocumentProxy, ratios: number[]) {
		if (this.destroyRef.destroyed || this.pdfDocument() !== pdf) return;

		this.pageRatios.set(ratios);
	}

	protected pageRatio(pageNum: number): number {
		const ratios = this.pageRatios();
		return ratios[pageNum - 1] ?? ratios[0] ?? DEFAULT_PAGE_RATIO;
	}

	onPdfError(error: unknown) {
		console.error('PDF loading error:', error);
		this.loadError.set('Erro ao carregar o PDF');
		this.isLoading.set(false);
	}

	onContextMenu(event: MouseEvent, _pageNumber: number) {
		event.preventDefault();
		this.contextMenuService.open(event, [
			{
				label: 'Baixar PDF',
				icon: 'download',
				action: () => this.downloadPdf(),
			},
		]);
	}

	downloadPdf() {
		const link = document.createElement('a');
		link.href = this.src();
		link.download = 'document.pdf';
		link.click();
	}

	private emitProgress() {
		if (this.isLoading()) return;
		this.pageChange.emit({
			pageIndex: this.currentPage() - 1,
			totalPages: this.totalPages(),
		});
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

	getCurrentPage(): number {
		return this.currentPage();
	}

	getTotalPages(): number {
		return this.totalPages();
	}
}
