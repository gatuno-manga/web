import {
	DecimalPipe,
	isPlatformBrowser,
	NgTemplateOutlet,
} from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	AfterViewInit,
	afterNextRender,
	ChangeDetectionStrategy,
	ChangeDetectorRef,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	effect,
	Injector,
	inject,
	NgZone,
	OnDestroy,
	OnInit,
	PLATFORM_ID,
	signal,
	ViewChild,
	viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { HeaderStateService } from '@core/services/browser/header-state.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { WakeLockService } from '@core/services/browser/wake-lock.service';
import { NotificationSeverity } from '@core/services/notification';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import {
	MqttService,
	MqttWatchEvent,
} from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { BookService } from '@features/books/services/book.service';
import {
	BookDeletedError,
	DownloadService,
} from '@features/books/services/download.service';
import { SavedPagesService } from '@features/books/services/saved-pages.service';
import { ChapterCommentsComponent } from '@features/reading/components/chapter-comments/chapter-comments.component';
import { ChapterListComponent } from '@features/reading/components/chapter-list/chapter-list.component';
import { EpubTocComponent } from '@features/reading/components/epub-toc/epub-toc.component';
import { ReaderSettingsPanelComponent } from '@features/reading/components/reader-settings-panel/reader-settings-panel.component';
import {
	DocumentProgressEvent,
	DocumentReaderComponent,
	ImageReaderComponent,
	ReadingProgressEvent,
	TextProgressEvent,
	TextReaderComponent,
} from '@features/reading/components/readers';
import { EpubReaderComponent } from '@features/reading/components/readers/epub-reader/epub-reader.component';
import { ChapterService } from '@features/reading/services/chapter.service';
import { HighlightService } from '@features/reading/services/highlight.service';
import { UnifiedReadingProgressService } from '@features/reading/services/unified-reading-progress.service';
import { VisibilityPrivacyService } from '@features/reading/services/visibility-privacy.service';
import { toggledDyslexiaMode } from '@features/reading/utils/dyslexia-mode';
import { steppedFontSize } from '@features/reading/utils/font-size';
import {
	countWords,
	readingMinutes,
} from '@features/reading/utils/reading-time';
import { SettingsService } from '@features/user/services/settings.service';
import { Chapter, ContentType, ImageMetadata, Page } from '@models/book.models';
import { ContextMenuItem } from '@models/context-menu.models';
import { OfflineChapter } from '@models/offline.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';
import { PromptModalComponent } from '@ui/molecules/notification/custom-components/prompt-modal/prompt-modal.component';
import { AsideComponent } from '@ui/organisms/aside/aside.component';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { fromEvent, lastValueFrom } from 'rxjs';
import { throttleTime } from 'rxjs/operators';
import { resolveResumePageIndex } from './resume-position';

const MAX_PAGE_MARKS = 60;
const MIN_SCROLL_TO_TOGGLE_BARS = 4;
const TEXT_SLIDER_STEP = 5;
const MIN_PDF_ZOOM = 50;
const MAX_PDF_ZOOM = 150;

function missingPagesText(count: number): string {
	if (count === 0) return '';
	return count === 1 ? 'falta 1 página' : `faltam ${count} páginas`;
}

type ChapterLoadOrigin =
	| 'route'
	| 'retry-modal'
	| 'refresh'
	| 'context-menu'
	| 'unknown';

type ChapterLoadFailureReason =
	| 'network'
	| 'not-found'
	| 'auth'
	| 'offline-cache-failure'
	| 'unknown';

type ChapterLoadSource = 'online' | 'offline' | 'unknown';

type ChapterLoadFailureDiagnostic = {
	chapterId: string;
	origin: ChapterLoadOrigin;
	reason: ChapterLoadFailureReason;
	source: ChapterLoadSource;
	forceOnline: boolean;
	silent: boolean;
	statusCode?: number;
};

@Component({
	selector: 'app-chapters',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		IconsComponent,
		RouterModule,
		DecimalPipe,
		NgTemplateOutlet,
		ChapterIndexPipe,
		AsideComponent,
		IconButtonComponent,
		ChapterListComponent,
		ReaderSettingsPanelComponent,
		ImageReaderComponent,
		TextReaderComponent,
		DocumentReaderComponent,
		EpubReaderComponent,
		EpubTocComponent,
		ChapterCommentsComponent,
		BlurhashComponent,
	],
	providers: [ChapterIndexPipe],
	templateUrl: './chapters.component.html',
	styleUrl: './chapters.component.scss',
	host: { '(window:keydown)': 'onKeydown($event)' },
})
export class ChaptersComponent implements OnInit, OnDestroy, AfterViewInit {
	private activatedRoute = inject(ActivatedRoute);
	private chapterService = inject(ChapterService);
	private chapterIndexPipe = inject(ChapterIndexPipe);
	private userTokenService = inject(UserTokenService);
	private modalNotificationService = inject(ModalNotificationService);
	private notificationService = inject(NotificationService);
	private metaDataService = inject(MetaDataService);
	private settingsService = inject(SettingsService);
	private bookWebsocketService = inject(MqttService);
	private downloadService = inject(DownloadService);
	private readingProgressService = inject(UnifiedReadingProgressService);
	private contextMenuService = inject(ContextMenuService);
	private savedPagesService = inject(SavedPagesService);
	private wakeLockService = inject(WakeLockService);
	public privacyService = inject(VisibilityPrivacyService);
	private highlightService = inject(HighlightService);
	private router = inject(Router);
	private platformId = inject(PLATFORM_ID);
	protected networkStatus = inject(NetworkStatusService);
	private ongoingWork = inject(OngoingWorkService);
	private cdr = inject(ChangeDetectorRef);
	private injector = inject(Injector);
	private headerStateService = inject(HeaderStateService);
	private ngZone = inject(NgZone);
	private bookService = inject(BookService);

	private dragMoveListener: ((e: MouseEvent | TouchEvent) => void) | null =
		null;
	private dragUpListener: (() => void) | null = null;

	progressBarRef = viewChild<ElementRef>('progressBarRef');
	@ViewChild(ImageReaderComponent) imageReader?: ImageReaderComponent;
	@ViewChild(TextReaderComponent) textReader?: TextReaderComponent;
	@ViewChild(DocumentReaderComponent)
	documentReader?: DocumentReaderComponent;
	// By name, because using the class here would undo its lazy loading.
	epubReader = viewChild<EpubReaderComponent>('epubReader');

	chapter = signal<Chapter | null>(null);
	bookBlurHash = signal<string | undefined>(undefined);
	bookDominantColor = signal<string | undefined>(undefined);
	bookMetadata = signal<ImageMetadata | undefined>(undefined);
	readingProgress = signal<number>(0);
	/** Page being read, from 0, and how many there are; 0 while unknown. */
	currentPage = signal(0);
	totalPages = signal(0);
	chapterRead = signal(false);
	/** Only narrow screens hide the bars; wide ones have room beside the page. */
	barsVisible = signal(true);
	listOpen = signal(false);
	settingsOpen = signal(false);
	pdfZoom = signal(100);
	protected readonly minPdfZoom = MIN_PDF_ZOOM;
	protected readonly maxPdfZoom = MAX_PDF_ZOOM;
	savedPageIndex = signal<number>(0);
	/** How many pages the offline copy lacks, whether or not it is what is open. */
	private missingPages = signal(0);
	protected missingPagesLabel = computed(() =>
		missingPagesText(this.missingPages()),
	);
	private resumingChapterId = signal<string | null>(null);
	protected isResuming = computed(
		() => this.resumingChapterId() === this.chapter()?.id,
	);

	private readonly chapterLoadErrorModalTitle = 'O capítulo não abriu';
	private readonly chapterLoadErrorModalMessage =
		'Confira a internet e tente de novo.';
	private activeChapterLoadErrorModalId: string | null = null;
	private dismissedChapterLoadErrorModalId: string | null = null;
	private suppressChapterLoadErrorOnClose = true;
	private currentChapterRouteId: string | null = null;
	private currentLoadRequestId = 0;
	private readonly READER_WAIT_LIMIT_MS = 20_000;

	private objectUrls: string[] = [];
	private destroyRef = inject(DestroyRef);
	private lastSavedPageIndex = 0;
	private hasReachedSavedPage = false;
	/** Until another chapter loads: scrolling would undo the finished one. */
	private isLeavingFinished = false;
	private hasMarkedCurrentChapterRead = false;
	/** After a resume, whose change of layout also scrolls, until the reader moves. */
	private isWaitingForReader = false;
	private readonly READ_THRESHOLD_PERCENTAGE = 80;
	private isNavigating = false;
	private isDragging = false;
	private lastScrollPosition = 0;

	settings = toSignal(this.settingsService.settings$, {
		initialValue: this.settingsService.getSettings(),
	});

	filterStyle = computed(() => {
		const s = this.settings();
		const parts: string[] = [];
		// Text has reading themes instead. A neutral filter would still cost
		// a layer as tall as the chapter.
		if (!this.isTextReader()) {
			if (s.brightness != null && s.brightness !== 100)
				parts.push(`brightness(${s.brightness}%)`);
			if (s.contrast != null && s.contrast !== 100)
				parts.push(`contrast(${s.contrast}%)`);
			if (s.grayScale) parts.push('grayscale(100%)');
			if (s.invert != null && s.invert > 0)
				parts.push(`invert(${s.invert}%)`);
		}

		// Apply CSS blur for non-image readers (Text/Document)
		if (this.privacyService.isBlurred() && !this.isImageReader()) {
			parts.push('blur(40px)');
		}

		return parts.length > 0 ? parts.join(' ') : 'none';
	});

	isBlurred = computed(() => this.privacyService.isBlurred());
	isImageReader = computed(() => {
		const chapter = this.chapter();
		return !chapter?.contentType || chapter?.contentType === 'image';
	});

	isEpub = computed(() => {
		const chapter = this.chapter();
		return (
			chapter?.contentType === 'document' &&
			chapter.documentFormat === 'epub'
		);
	});

	/** Text that flows to fit the screen, instead of fixed pages. */
	isTextReader = computed(
		() => this.chapter()?.contentType === 'text' || this.isEpub(),
	);
	isPdf = computed(() => {
		const chapter = this.chapter();
		return (
			chapter?.contentType === 'document' &&
			(chapter.documentFormat ?? 'pdf') === 'pdf'
		);
	});

	readingTheme = computed(() => {
		const theme = this.settings().readingTheme;
		return this.isTextReader() && theme !== 'default' ? theme : null;
	});

	/** How far the reader is, from 0 to 100. */
	progress = computed(() =>
		this.totalPages() > 0 && !this.isTextReader()
			? ((this.currentPage() + 1) / this.totalPages()) * 100
			: this.readingProgress(),
	);

	hasProgress = computed(() => this.isTextReader() || this.totalPages() > 0);

	pageMarks = computed(() => {
		const pages = this.isTextReader() ? 0 : this.totalPages();
		return pages > 1 && pages <= MAX_PAGE_MARKS ? pages : null;
	});

	positionLabel = computed(() =>
		this.isTextReader()
			? `${Math.round(this.progress())}%`
			: `${this.currentPage() + 1} de ${this.totalPages()}`,
	);

	/** Pages count from 1; a text, which has none, goes from 0 to 100%. */
	protected slider = computed(() =>
		this.isTextReader()
			? {
					min: 0,
					max: 100,
					now: Math.round(this.progress()),
					text: this.positionLabel(),
				}
			: {
					min: 1,
					max: this.totalPages(),
					now: this.currentPage() + 1,
					text: `Página ${this.positionLabel()}`,
				},
	);

	private textMinutes = computed(() =>
		this.isTextReader()
			? readingMinutes(countWords(this.chapter()?.content ?? ''))
			: 0,
	);

	/** In the open section of an EPUB, or in the whole chapter. */
	minutesLeft = computed(() =>
		this.isEpub()
			? (this.epubReader()?.minutesLeft() ?? 0)
			: Math.ceil(this.textMinutes() * (1 - this.progress() / 100)),
	);

	/** Read out by screen readers only at every tenth of the chapter. */
	announcedProgress = computed(() => Math.floor(this.progress() / 10) * 10);

	admin = this.userTokenService.isAdminSignal;

	constructor() {
		effect(() => {
			const s = this.settings();
			if (isPlatformBrowser(this.platformId)) {
				if (s.keepAwake) {
					this.wakeLockService.request();
				} else {
					this.wakeLockService.release();
				}
			}
		});

		effect(() => {
			const currentModal = this.notificationService.modal();
			const isChapterLoadErrorModal =
				currentModal?.title === this.chapterLoadErrorModalTitle &&
				currentModal.description === this.chapterLoadErrorModalMessage;

			if (
				!isChapterLoadErrorModal &&
				this.activeChapterLoadErrorModalId
			) {
				if (this.suppressChapterLoadErrorOnClose) {
					this.dismissedChapterLoadErrorModalId =
						this.activeChapterLoadErrorModalId;
				}
				this.activeChapterLoadErrorModalId = null;
				this.suppressChapterLoadErrorOnClose = true;
			}
		});

		// All data fetching and navigation logic must run only in the browser.
		// This component is interactive and requires user auth state — it must NOT
		// make HTTP requests during SSR (Node.js cannot reach localhost:3000 in Docker).
		if (isPlatformBrowser(this.platformId)) {
			this.activatedRoute.paramMap
				.pipe(takeUntilDestroyed())
				.subscribe((params) => {
					const chapterId = params.get('chapter');
					const bookId = params.get('id');

					if (bookId) {
						this.bookService.getBook(bookId).subscribe({
							next: (book) => {
								if (book) {
									this.bookBlurHash.set(
										book.blurHash ??
											book.coverMetadata?.blurHash,
									);
									this.bookDominantColor.set(
										book.dominantColor ??
											book.coverMetadata?.dominantColor,
									);
									this.bookMetadata.set(book.coverMetadata);
								}
							},
						});
					}

					if (chapterId) {
						if (this.currentChapterRouteId !== chapterId) {
							this.currentChapterRouteId = chapterId;
							this.dismissedChapterLoadErrorModalId = null;
							this.scrollToTop();
						}
						this.loadChapter(chapterId, false, false, 'route');
						if (
							bookId &&
							this.userTokenService.hasValidAccessTokenSignal()
						) {
							this.setupWebSocket(chapterId, bookId);
						}
					} else {
						this.backPage();
					}
				});
		}

		afterNextRender(
			() => {
				this.setupScrollListener();
			},
			{ injector: this.injector },
		);
	}

	ngOnInit(): void {
		this.headerStateService.setHidden(true);
	}

	ngAfterViewInit() {
		if (!isPlatformBrowser(this.platformId)) return;
	}

	private setupScrollListener() {
		this.lastScrollPosition =
			window.scrollY || document.documentElement.scrollTop || 0;

		this.ngZone.runOutsideAngular(() => {
			fromEvent(window, 'scroll')
				.pipe(
					throttleTime(50, undefined, {
						leading: true,
						trailing: true,
					}),
					takeUntilDestroyed(this.destroyRef),
				)
				.subscribe(() => {
					const currentScroll =
						window.scrollY ||
						document.documentElement.scrollTop ||
						0;

					const distance = currentScroll - this.lastScrollPosition;
					if (Math.abs(distance) < MIN_SCROLL_TO_TOGGLE_BARS) return;

					this.barsVisible.set(distance < 0 || currentScroll <= 0);
					this.lastScrollPosition = currentScroll;
				});
		});
	}

	private cleanupDragListeners() {
		if (this.dragMoveListener) {
			document.removeEventListener(
				'mousemove',
				this.dragMoveListener as EventListener,
			);
			document.removeEventListener(
				'touchmove',
				this.dragMoveListener as EventListener,
			);
			this.dragMoveListener = null;
		}
		if (this.dragUpListener) {
			document.removeEventListener('mouseup', this.dragUpListener);
			document.removeEventListener('touchend', this.dragUpListener);
			this.dragUpListener = null;
		}
	}

	ngOnDestroy() {
		this.cleanupDragListeners();
		this.headerStateService.setHidden(false);
		// Drops a load still under way, which would report a failure.
		this.currentLoadRequestId++;
		this.revokeObjectUrls();
	}

	private createObjectUrl(blob: Blob): string {
		const url = URL.createObjectURL(blob);
		this.objectUrls.push(url);
		return url;
	}

	private revokeObjectUrls() {
		for (const url of this.objectUrls) {
			URL.revokeObjectURL(url);
		}
		this.objectUrls = [];
	}

	private setupWebSocket(chapterId: string, bookId: string) {
		if (
			!isPlatformBrowser(this.platformId) ||
			!this.userTokenService.hasValidAccessTokenSignal()
		) {
			return;
		}

		this.ngZone.runOutsideAngular(() => {
			if (
				!this.bookWebsocketService.connectionState() ||
				String(this.bookWebsocketService.connectionState()) !==
					'connected'
			) {
				this.bookWebsocketService.connect();
			}

			this.bookWebsocketService
				.watchChapter(chapterId, bookId)
				.pipe(takeUntilDestroyed(this.destroyRef))
				.subscribe((typedEvent: MqttWatchEvent) => {
					if (
						typedEvent.type === 'chapter.updated' ||
						typedEvent.type === 'chapter.scraping.completed'
					) {
						this.ngZone.run(() => this.refreshChapter());
					}
				});
		});
	}

	async loadChapter(
		id: string,
		forceOnline = false,
		silent = false,
		origin: ChapterLoadOrigin = 'unknown',
	) {
		const requestId = ++this.currentLoadRequestId;
		// Um progresso gravado antes de saber a página salva valeria mais que ela.
		this.lastSavedPageIndex = Number.POSITIVE_INFINITY;
		this.hasReachedSavedPage = false;
		this.isLeavingFinished = false;
		this.hasMarkedCurrentChapterRead = false;
		this.isWaitingForReader = false;
		this.readingProgress.set(0);
		this.currentPage.set(0);
		this.totalPages.set(0);
		this.chapterRead.set(false);
		this.barsVisible.set(true);
		this.pdfZoom.set(100);
		this.savedPageIndex.set(0);
		this.chapter.set(null);
		this.revokeObjectUrls();
		try {
			const chapter = await this.resolveChapterData(id, forceOnline);
			if (this.currentLoadRequestId !== requestId) return;

			if (!chapter) {
				const nullFailure = await this.classifyChapterLoadFailureOnNull(
					id,
					forceOnline,
				);
				if (this.currentLoadRequestId !== requestId) return;
				this.reportChapterLoadFailure({
					chapterId: id,
					origin,
					reason: nullFailure.reason,
					source: nullFailure.source,
					forceOnline,
					silent,
				});
				if (!silent) this.showChapterLoadErrorModal(id);
				return;
			}

			const missingPages = await this.countMissingPages(chapter);
			if (this.currentLoadRequestId !== requestId) return;

			this.missingPages.set(missingPages);
			this.chapter.set(chapter);
			if (!silent && this.lacksPages(chapter)) {
				this.notificationService.warning(
					`Você está lendo sem conexão e ${this.missingPagesLabel()} deste capítulo.`,
				);
			}
			this.totalPages.set(chapter.pages?.length ?? 0);
			this.dismissedChapterLoadErrorModalId = null;
			this.updateMetadata(chapter);

			try {
				await this.restoreReadingProgress();
			} catch (e) {
				this.lastSavedPageIndex = 0;
				console.warn('Erro ao restaurar progresso:', e);
			}
		} catch (e) {
			if (this.currentLoadRequestId !== requestId) return;
			const failedRequest = this.classifyChapterLoadFailureFromError(e);
			this.reportChapterLoadFailure(
				{
					chapterId: id,
					origin,
					reason: failedRequest.reason,
					source: failedRequest.source,
					forceOnline,
					silent,
					statusCode: failedRequest.statusCode,
				},
				e,
			);
			if (!silent) this.showChapterLoadErrorModal(id);
		}
	}

	private async resolveChapterData(
		id: string,
		forceOnline: boolean,
	): Promise<Chapter | null> {
		if (!forceOnline) {
			const isDownloaded =
				await this.downloadService.isChapterDownloaded(id);
			if (isDownloaded) {
				return this.loadOfflineChapter(id);
			}
		}
		if (this.networkStatus.isOffline()) {
			const partial = await this.loadPartialChapter(id);
			if (partial) return partial;
		}
		try {
			return await lastValueFrom(this.chapterService.getChapter(id));
		} catch (error) {
			// The service worker answers 504 when the server is out of reach.
			const isUnreachable =
				error instanceof HttpErrorResponse &&
				(error.status === 0 || error.status === 504);
			const partial = isUnreachable
				? await this.loadPartialChapter(id)
				: null;
			if (partial) return partial;
			throw error;
		}
	}

	private async loadPartialChapter(id: string): Promise<Chapter | null> {
		const saved = await this.downloadService.getChapter(id);
		return saved?.status === 'partial' ? this.loadOfflineChapter(id) : null;
	}

	private lacksPages(chapter: Chapter): boolean {
		return !!chapter.pages?.some((page) => page.missing);
	}

	private async countMissingPages({ id, pages }: Chapter): Promise<number> {
		const shown = pages?.filter((page) => page.missing).length;
		if (shown) return shown;
		try {
			const saved = await this.downloadService.getChapter(id);
			return saved?.missingPages?.length ?? 0;
		} catch {
			return 0;
		}
	}

	async downloadMissingPages() {
		const opened = this.chapter();
		if (!opened || this.isResuming()) return;

		const label = `Capítulo ${opened.index}`;
		this.resumingChapterId.set(opened.id);
		try {
			const isComplete = await this.ongoingWork.track(async () => {
				const [save, book, chapter] = await Promise.all([
					this.downloadService.startBookDownload(opened.bookId),
					lastValueFrom(this.bookService.getBook(opened.bookId)),
					lastValueFrom(this.chapterService.getChapter(opened.id)),
				]);
				return save(book, chapter);
			});
			const missing = await this.showDownloadedPages(opened.id);
			if (isComplete) {
				this.notificationService.success(
					`${label} baixado por inteiro.`,
				);
			} else {
				this.notificationService.warning(
					`${label} ainda incompleto: ${missingPagesText(missing)}. Tente de novo.`,
				);
			}
		} catch (error) {
			if (error instanceof BookDeletedError) {
				this.notificationService.warning(
					'O livro foi excluído dos downloads.',
				);
				if (this.chapter()?.id === opened.id) this.missingPages.set(0);
				return;
			}
			console.error('Error resuming download', error);
			const isFull =
				error instanceof Error && error.name === 'QuotaExceededError';
			this.notificationService.error(
				isFull
					? 'Não há espaço no dispositivo para as páginas que faltam. Exclua algum download e tente de novo.'
					: 'Não foi possível baixar as páginas que faltam. Verifique sua conexão e tente de novo.',
			);
		} finally {
			this.resumingChapterId.update((id) =>
				id === opened.id ? null : id,
			);
		}
	}

	/** Fills the open chapter without moving the reader. Returns how many pages are still missing. */
	private async showDownloadedPages(id: string): Promise<number> {
		const saved = await this.downloadService.getChapter(id);
		const missing = saved?.missingPages?.length ?? 0;
		const current = this.chapter();
		if (this.destroyRef.destroyed || current?.id !== id) return missing;

		this.isWaitingForReader = true;
		if (saved && this.lacksPages(current)) {
			const wasReplaced =
				saved.pages.length + missing !== current.pages.length ||
				current.pages.some(
					(page, position) =>
						!page.missing &&
						page.key !== saved.pageKeys?.[position],
				);
			if (wasReplaced) {
				const loading = this.loadChapter(id, false, true, 'refresh');
				this.isWaitingForReader = true;
				await loading;
				return missing;
			}
			this.chapter.set({
				...current,
				pages: this.offlinePages(saved, current.pages),
			});
		}
		this.missingPages.set(missing);
		return missing;
	}

	/** Every page in its position, reusing the ones already shown. */
	private offlinePages(saved: OfflineChapter, shown: Page[] = []): Page[] {
		const missing = new Set(saved.missingPages);
		const blobs = saved.pages.values();
		return Array.from(
			{ length: saved.pages.length + missing.size },
			(_, position) => {
				const index = position.toString();
				const blob = missing.has(position)
					? undefined
					: blobs.next().value;
				const key = saved.pageKeys?.[position];
				if (!blob) return { index, path: '', missing: true };

				const page = shown[position];
				return page && !page.missing
					? page
					: { index, path: this.createObjectUrl(blob), key };
			},
		);
	}

	private async classifyChapterLoadFailureOnNull(
		chapterId: string,
		forceOnline: boolean,
	): Promise<{
		reason: ChapterLoadFailureReason;
		source: ChapterLoadSource;
	}> {
		if (!forceOnline) {
			const isDownloaded =
				await this.downloadService.isChapterDownloaded(chapterId);
			if (isDownloaded) {
				return {
					reason: 'offline-cache-failure',
					source: 'offline',
				};
			}
		}

		if (this.networkStatus.isOffline()) {
			return {
				reason: 'network',
				source: 'online',
			};
		}

		return {
			reason: 'unknown',
			source: forceOnline ? 'online' : 'unknown',
		};
	}

	private classifyChapterLoadFailureFromError(error: unknown): {
		reason: ChapterLoadFailureReason;
		source: ChapterLoadSource;
		statusCode?: number;
	} {
		const HTTP_ERROR_MAP: Record<number, ChapterLoadFailureReason> = {
			404: 'not-found',
			401: 'auth',
			403: 'auth',
			0: 'network',
		};

		if (error instanceof HttpErrorResponse) {
			const reason = HTTP_ERROR_MAP[error.status] || 'unknown';
			return {
				reason,
				source: 'online',
				statusCode: error.status,
			};
		}

		if (this.networkStatus.isOffline()) {
			return {
				reason: 'network',
				source: 'unknown',
			};
		}

		return {
			reason: 'unknown',
			source: 'unknown',
		};
	}

	private reportChapterLoadFailure(
		diagnostic: ChapterLoadFailureDiagnostic,
		error?: unknown,
	): void {
		const summary = `[chapter=${diagnostic.chapterId}] reason=${diagnostic.reason} source=${diagnostic.source} origin=${diagnostic.origin} forceOnline=${diagnostic.forceOnline} silent=${diagnostic.silent}${
			diagnostic.statusCode !== undefined
				? ` status=${diagnostic.statusCode}`
				: ''
		}`;

		if (error !== undefined) {
			console.error(
				'Erro ao carregar capítulo',
				summary,
				diagnostic,
				error,
			);
			return;
		}

		console.error('Erro ao carregar capítulo', summary, diagnostic);
	}

	private showChapterLoadErrorModal(chapterId: string): void {
		if (
			this.activeChapterLoadErrorModalId === chapterId ||
			this.dismissedChapterLoadErrorModalId === chapterId
		) {
			return;
		}

		this.activeChapterLoadErrorModalId = chapterId;
		this.suppressChapterLoadErrorOnClose = true;

		this.modalNotificationService.show(
			this.chapterLoadErrorModalTitle,
			this.chapterLoadErrorModalMessage,
			[
				{
					label: 'Voltar',
					type: 'secondary',
					callback: () => {
						this.activeChapterLoadErrorModalId = null;
						this.backPage();
					},
				},
				{
					label: 'Tentar de novo',
					type: 'primary',
					callback: () => {
						this.activeChapterLoadErrorModalId = null;
						this.suppressChapterLoadErrorOnClose = false;
						this.dismissedChapterLoadErrorModalId = null;
						void this.loadChapter(
							chapterId,
							true,
							false,
							'retry-modal',
						);
					},
				},
			],
			'error',
		);
	}

	private async loadOfflineChapter(id: string): Promise<Chapter | null> {
		try {
			const offlineChapter = await this.downloadService.getChapter(id);
			if (!offlineChapter) return null;

			const offlineBook = await this.downloadService.getBook(
				offlineChapter.bookId,
			);
			if (this.destroyRef.destroyed) return null;

			return {
				id: offlineChapter.id,
				bookId: offlineChapter.bookId,
				title: offlineChapter.title,
				index: offlineChapter.index,
				pages: this.offlinePages(offlineChapter),
				bookTitle: offlineBook?.title || '',
				totalChapters: offlineBook?.totalChapters || 0,
				originalUrl: '',
				next: offlineChapter.next,
				previous: offlineChapter.previous,
				contentType: offlineChapter.contentType || 'image',
				content: offlineChapter.content,
				contentFormat: offlineChapter.contentFormat,
				documentPath: offlineChapter.document
					? this.createObjectUrl(offlineChapter.document)
					: undefined,
				documentFormat: offlineChapter.documentFormat,
			};
		} catch (e) {
			console.error('Error loading offline chapter', e);
			return null;
		}
	}

	// === Progress handlers for different reader types ===

	private updateProgressState(
		pageIndex: number,
		visualProgressPercentage: number,
		isLastPage = false,
	) {
		if (this.isNavigating || this.isDragging) return;

		const currentChapter = this.chapter();
		if (!currentChapter) return;

		// Atualiza progresso visual
		this.readingProgress.set(visualProgressPercentage);

		// O leitor abre no topo e só depois rola até a página salva; as páginas
		// desse caminho não são leitura.
		if (
			!this.hasReachedSavedPage &&
			pageIndex >= this.lastSavedPageIndex - 1
		) {
			this.hasReachedSavedPage = true;
			// Por arredondamento o texto pode parar uma página antes da salva, e
			// gravá-la faria o capítulo recuar a cada abertura.
			this.lastSavedPageIndex = Math.min(
				pageIndex,
				this.lastSavedPageIndex,
			);
		}
		// Um capítulo terminado reabre no topo, também numa recarga: a primeira
		// página não diz nada de novo e apagaria que ele foi lido até o fim.
		const isBackAtTopOfFinished =
			pageIndex === 0 &&
			resolveResumePageIndex(
				this.lastSavedPageIndex,
				currentChapter.pages?.length ?? 0,
			) === 0;
		if (
			this.hasReachedSavedPage &&
			!this.isLeavingFinished &&
			pageIndex !== this.lastSavedPageIndex &&
			!isBackAtTopOfFinished
		) {
			this.lastSavedPageIndex = pageIndex;
			this.readingProgressService.saveProgress(
				currentChapter.id,
				currentChapter.bookId,
				pageIndex,
			);
		}

		this.markAsReadNearTheEnd(visualProgressPercentage, isLastPage);
	}

	private markAsReadNearTheEnd(percentage: number, isLastPage = false) {
		if (this.isNavigating || this.isDragging) return;

		const currentChapter = this.chapter();
		// Nobody has read a chapter that still lacks pages.
		if (
			currentChapter &&
			!this.isWaitingForReader &&
			!this.lacksPages(currentChapter) &&
			(percentage >= this.READ_THRESHOLD_PERCENTAGE || isLastPage)
		) {
			void this.markCurrentChapterAsRead();
		}
	}

	private async markCurrentChapterAsRead(): Promise<void> {
		if (this.hasMarkedCurrentChapterRead) return;

		const current = this.chapter();
		if (!current) return;

		this.hasMarkedCurrentChapterRead = true;
		// Visitors have no read marks: nothing is recorded for them.
		this.chapterRead.set(this.userTokenService.hasValidAccessTokenSignal());
		await this.readingProgressService.markChapterRead(current.id);
	}

	private handlePagedProgress(event: {
		pageIndex: number;
		totalPages: number;
		scrollPercentage?: number;
	}): void {
		if (event.totalPages <= 0 || !this.chapter()) return;
		this.totalPages.set(event.totalPages);
		if (!this.isDragging) this.currentPage.set(event.pageIndex);
		const percent =
			event.scrollPercentage !== undefined
				? event.scrollPercentage
				: ((event.pageIndex + 1) / event.totalPages) * 100;
		const isLastPage = event.pageIndex >= event.totalPages - 1;
		this.updateProgressState(event.pageIndex, percent, isLastPage);
	}

	onReaderMove() {
		if (!this.isWaitingForReader) return;
		this.isWaitingForReader = false;
		// Images report every scroll, and the last report may be older than the
		// sizes on the screen. The other readers are silent when they stay at the end.
		if (!this.isImageReader()) {
			this.markAsReadNearTheEnd(this.readingProgress());
		}
	}

	onImageProgress(event: ReadingProgressEvent) {
		this.handlePagedProgress(event);
	}

	onTextProgress(event: TextProgressEvent) {
		this.updateProgressState(event.pageIndex, event.scrollPercentage);
	}

	onDocumentProgress(event: DocumentProgressEvent) {
		this.handlePagedProgress(event);
	}

	unblur() {
		this.privacyService.unblurManually();
	}

	onTextSelection() {
		const ranges = this.highlightService.getSelectionRanges();
		if (ranges.length > 0) {
			this.highlightService.createHighlight('reading-selection', ranges);
		}
	}

	clearHighlights() {
		this.highlightService.clearAllHighlights();
	}

	/** The kind of settings that apply to the chapter. */
	getContentType(): ContentType {
		if (this.isEpub()) return 'text';
		return this.chapter()?.contentType || 'image';
	}
	private updateMetadata(chapter: Chapter) {
		if (chapter) {
			this.metaDataService.setMetaData({
				title: `${chapter.bookTitle} - ${chapter.title || `Capítulo ${chapter.index}`}`,
				description: `Leia o capítulo ${chapter.index} de ${chapter.bookTitle}`,
				image: chapter.pages?.[0]?.path || '',
			});
		}
	}

	refreshChapter() {
		const current = this.chapter();
		if (current) this.loadChapter(current.id, false, true, 'refresh');
	}

	scrollToTop() {
		if (isPlatformBrowser(this.platformId)) {
			window.scrollTo({ top: 0, behavior: 'instant' });
		}
	}

	private seekToPage(pageIndex: number) {
		this.currentPage.set(pageIndex);
		(this.imageReader ?? this.documentReader)?.scrollToPage(pageIndex);
	}

	onSliderKeydown(event: KeyboardEvent) {
		if (event.altKey || event.ctrlKey || event.metaKey) return;

		const { min, max, now } = this.slider();
		const step = this.isTextReader() ? TEXT_SLIDER_STEP : 1;
		const targets: Record<string, number | undefined> = {
			ArrowRight: now + step,
			ArrowUp: now + step,
			ArrowLeft: now - step,
			ArrowDown: now - step,
			Home: min,
			End: max,
		};
		const target = targets[event.key];
		if (target === undefined) return;

		// Also tells onKeydown() not to change the chapter.
		event.preventDefault();
		const value = Math.min(max, Math.max(min, target));
		if (this.isTextReader()) {
			this.readingProgress.set(value);
			(this.textReader ?? this.epubReader())?.scrollToPercentage(value);
		} else {
			this.seekToPage(value - 1);
		}
		this.onReaderMove();
	}

	startDrag(event: MouseEvent | TouchEvent) {
		const progressBar = this.progressBarRef()?.nativeElement;
		if (!progressBar) return;

		this.isDragging = true;

		const calculateProgress = (clientX: number) => {
			const rect = progressBar.getBoundingClientRect();
			const offsetX = clientX - rect.left;
			let percentage = (offsetX / rect.width) * 100;
			percentage = Math.max(0, Math.min(100, percentage));

			this.readingProgress.set(percentage);

			const chapter = this.chapter();
			if (!chapter) return;

			if (this.isEpub()) {
				this.epubReader()?.scrollToPercentage(percentage);
			} else if (chapter.contentType === 'text' && this.textReader) {
				this.textReader.scrollToPercentage(percentage);
			} else if (
				chapter.contentType === 'document' &&
				this.documentReader
			) {
				const total = this.documentReader.getTotalPages();
				const pageIndex = Math.min(
					Math.floor((percentage / 100) * total),
					total - 1,
				);
				this.seekToPage(pageIndex);
			} else if (this.imageReader) {
				const total = chapter.pages?.length || 0;
				if (total > 0) {
					const pageIndex = Math.min(
						Math.floor((percentage / 100) * total),
						total - 1,
					);
					this.seekToPage(pageIndex);
				}
			}
		};

		this.dragMoveListener = (moveEvent: MouseEvent | TouchEvent) => {
			const clientX =
				'touches' in moveEvent
					? moveEvent.touches[0].clientX
					: (moveEvent as MouseEvent).clientX;
			calculateProgress(clientX);
		};

		this.dragUpListener = () => {
			this.isDragging = false;
			this.cleanupDragListeners();
			this.onReaderMove();
		};

		document.addEventListener('mousemove', this.dragMoveListener, {
			passive: true,
		});
		document.addEventListener('mouseup', this.dragUpListener, {
			passive: true,
		});
		document.addEventListener('touchmove', this.dragMoveListener, {
			passive: true,
		});
		document.addEventListener('touchend', this.dragUpListener, {
			passive: true,
		});

		const clientX =
			'touches' in event
				? event.touches[0].clientX
				: (event as MouseEvent).clientX;
		calculateProgress(clientX);
	}

	private async restoreReadingProgress() {
		const currentChapter = this.chapter();
		if (!currentChapter) return;

		const requestId = this.currentLoadRequestId;
		const progress = await this.readingProgressService.getProgress(
			currentChapter.id,
		);
		if (this.currentLoadRequestId !== requestId) return;
		const totalPages = currentChapter.pages?.length || 0;
		const savedPageIndex = progress?.pageIndex || 0;

		const targetPageIndex = resolveResumePageIndex(
			savedPageIndex,
			totalPages,
		);

		this.lastSavedPageIndex = targetPageIndex;
		// O template converte este valor em rolagem supondo 10 páginas, o que
		// adiantaria o texto; nele, só scrollToPage conhece o total.
		this.savedPageIndex.set(
			currentChapter.contentType === 'text' ? 0 : targetPageIndex,
		);

		if (targetPageIndex > 0) {
			this.scrollToPageWhenReady(targetPageIndex, requestId);
		} else {
			this.readingProgress.set(0);
			setTimeout(() => {
				// The reader may have left, and this would scroll another page.
				if (this.currentLoadRequestId === requestId) this.scrollToTop();
			}, 200);
		}
	}

	private scrollToPageWhenReady(
		pageIndex: number,
		requestId: number,
		deadline = Date.now() + this.READER_WAIT_LIMIT_MS,
	) {
		// Delay to ensure readers are rendered and ready
		setTimeout(() => {
			if (
				this.destroyRef.destroyed ||
				this.currentLoadRequestId !== requestId
			) {
				return;
			}
			// O texto aparece depois do leitor; sem ele não há altura para rolar.
			const textIsRendered = !!this.textReader
				?.contentRef()
				?.nativeElement.textContent.trim();
			const reader =
				this.imageReader ??
				this.documentReader ??
				(this.epubReader()?.isReady()
					? this.epubReader()
					: undefined) ??
				(textIsRendered ? this.textReader : undefined);
			if (reader) {
				reader.scrollToPage(pageIndex);
				return;
			}
			// Um capítulo vazio ou que falhou ao renderizar nunca fica pronto.
			if (Date.now() >= deadline) return;
			// O @defer que cria o leitor não atualiza o @ViewChild desta tela.
			this.cdr.markForCheck();
			this.scrollToPageWhenReady(pageIndex, requestId, deadline);
		}, 200);
	}

	async nextPage() {
		if (this.epubReader()?.next()) return;
		await this.handleChapterTransition('next');
	}

	async previousPage() {
		if (this.epubReader()?.previous()) return;
		await this.handleChapterTransition('previous');
	}

	private async handleChapterTransition(direction: 'next' | 'previous') {
		const current = this.chapter();
		if (!current) return;

		const targetChapterId =
			direction === 'next' ? current.next : current.previous;
		if (!targetChapterId) return;

		if (direction === 'next') {
			const isNextDownloaded =
				await this.downloadService.isChapterDownloaded(targetChapterId);
			if (
				!isNextDownloaded &&
				this.networkStatus.isOffline() &&
				!(await this.downloadService.getChapter(targetChapterId))
			) {
				this.modalNotificationService.show(
					'Acabaram os baixados',
					'Este é o último capítulo baixado. Conecte para continuar.',
					[{ label: 'Entendi', type: 'primary' }],
					'warning',
				);
				return;
			}
			if (!this.lacksPages(current)) {
				this.isLeavingFinished = true;
				try {
					await this.markChapterAsCompleted();
				} catch (e) {
					this.isLeavingFinished = false;
					throw e;
				}
			}
		}

		this.navigateToChapter(targetChapterId);
	}

	private async markChapterAsCompleted() {
		await this.markCurrentChapterAsRead();

		const current = this.chapter();
		if (current?.pages) {
			const lastPageIndex = current.pages.length - 1;

			await this.readingProgressService.saveProgressImmediate(
				current.id,
				current.bookId,
				lastPageIndex,
				current.pages.length,
				true,
			);
		}
	}

	private navigateToChapter(chapterId: string) {
		this.isNavigating = true;
		this.router
			.navigate(['../', chapterId], { relativeTo: this.activatedRoute })
			.then(() => {
				this.scrollToTop();
				setTimeout(() => {
					this.isNavigating = false;
				}, 500);
			});
	}

	backPage() {
		this.router.navigate(['../'], { relativeTo: this.activatedRoute });
	}

	resetChapter() {
		const current = this.chapter();
		if (current) {
			this.modalNotificationService.show(
				`Redefinir o capítulo ${this.chapterIndexPipe.transform(current.index)}?`,
				'As páginas são buscadas de novo na fonte.',
				[
					{ label: 'Cancelar', type: 'secondary' },
					{
						label: 'Redefinir',
						type: 'primary',
						callback: () => {
							this.chapterService
								.resetChapter(current.id)
								.subscribe(() => {
									this.backPage();
								});
						},
					},
				],
				'warning',
			);
		}
	}

	openSettings() {
		this.settingsOpen.set(true);
	}

	confirmReset() {
		this.listOpen.set(false);
		this.resetChapter();
	}

	toggleDyslexiaMode() {
		this.settingsService.updateSettings(
			toggledDyslexiaMode(this.settings()),
		);
	}

	changeZoom(delta: number) {
		this.pdfZoom.update((zoom) =>
			Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, zoom + delta)),
		);
	}

	/** On narrow screens, a tap on the middle of the page shows or hides the bars. */
	onPagesClick(event: MouseEvent) {
		const target = event.target as HTMLElement;
		const height = event.clientY / window.innerHeight;
		if (
			target.closest('a, button, input') ||
			height < 0.25 ||
			height > 0.75 ||
			window.getSelection()?.toString()
		) {
			return;
		}
		this.barsVisible.update((visible) => !visible);
	}

	onKeydown(event: KeyboardEvent) {
		const target = event.target;
		const isBusy =
			event.defaultPrevented ||
			this.listOpen() ||
			!!this.notificationService.modal() ||
			(target instanceof Element &&
				!!target.closest(
					'input, textarea, select, [contenteditable], [role="combobox"], [role="dialog"]',
				));
		if (isBusy || !this.chapter()) return;

		if (this.runShortcut(event)) event.preventDefault();
	}

	private runShortcut(event: KeyboardEvent): boolean {
		const isText = this.isTextReader();
		const hasControl = event.ctrlKey || event.metaKey;

		if (event.altKey) {
			if (!isText || hasControl || event.code !== 'KeyD') return false;
			this.toggleDyslexiaMode();
			return true;
		}
		if (hasControl) {
			const delta = { '=': 1, '+': 1, '-': -1 }[event.key];
			if (!isText || !delta) return false;
			this.settingsService.updateSettings({
				fontSize: steppedFontSize(
					this.settings().fontSize ?? 18,
					delta,
				),
			});
			return true;
		}

		switch (event.key) {
			case 'ArrowLeft':
			case 'ArrowRight':
				if (event.shiftKey || event.repeat) return false;
				if (event.key === 'ArrowLeft') void this.previousPage();
				else void this.nextPage();
				return true;
			case 'ArrowUp':
			case 'ArrowDown':
				if (event.shiftKey || !isText || !this.settings().readingRuler)
					return false;
				(this.textReader ?? this.epubReader())?.moveRuler(
					event.key === 'ArrowDown' ? 1 : -1,
				);
				return true;
			case 's':
			case 'S':
				this.openSettings();
				return true;
			default:
				return false;
		}
	}

	openOriginalLink() {
		const current = this.chapter();
		if (current?.originalUrl) {
			window.open(current.originalUrl, '_blank');
		}
	}

	onContextMenu(event: MouseEvent, page: Page, index: number) {
		const currentChapter = this.chapter();
		if (!currentChapter) return;

		const items: ContextMenuItem[] = [
			{
				label: 'Baixar Página',
				icon: 'download',
				action: () => {
					const filename = `Page ${index + 1} - Chapter ${currentChapter.index}.jpg`;
					this.downloadService.saveToDevice(page.path, filename);
				},
			},
			{
				label: 'Salvar Página',
				icon: 'bookmark',
				action: () => {
					if (!page.id) {
						this.loadChapter(
							currentChapter.id,
							true,
							false,
							'context-menu',
						).then(() => {
							const updatedChapter = this.chapter();
							if (updatedChapter) {
								const updatedPage = updatedChapter.pages.find(
									(p) => p.index === page.index,
								);
								if (updatedPage?.id) {
									this.savePage(updatedPage, currentChapter);
								} else {
									this.notificationService.warning(
										'Não foi possível obter os dados da página. Verifique sua conexão.',
									);
								}
							}
						});
						return;
					}

					this.savePage(page, currentChapter);
				},
			},
		];

		if (this.admin()) {
			items.push({ type: 'separator' });
			items.push({
				label: 'Link da Imagem',
				icon: 'file',
				action: () => {
					const imageUrl = this.toAbsoluteImageUrl(page.path);

					navigator.clipboard.writeText(imageUrl).then(() => {
						this.notificationService.success(
							'Link da imagem copiado para a área de transferência!',
						);
					});
				},
			});
		}

		this.contextMenuService.open(event, items);
	}

	private lastTapTime = 0;

	onZoneTouch(event: TouchEvent) {
		const currentTime = Date.now();
		const tapLength = currentTime - this.lastTapTime;

		if (tapLength < 300 && tapLength > 0) {
			this.nextPage();
			if (event.cancelable) {
				event.preventDefault();
			}
		}
		this.lastTapTime = currentTime;
	}

	onPagesDoubleClick(event: MouseEvent) {
		const host = event.currentTarget as HTMLElement | null;
		if (!host) {
			return;
		}

		const selectedText = window.getSelection()?.toString().trim();
		if (selectedText && !this.isImageReader()) {
			return;
		}

		const rect = host.getBoundingClientRect();
		const clickY = event.clientY - rect.top;
		const triggerZoneStart = rect.height * 0.3;

		if (clickY >= triggerZoneStart) {
			this.nextPage();
		}
	}

	private toAbsoluteImageUrl(path: string): string {
		if (!path) {
			return '';
		}

		try {
			return new URL(path).toString();
		} catch {
			const normalizedPath = path.startsWith('/') ? path : `/${path}`;
			return `${window.location.origin}${normalizedPath}`;
		}
	}

	private savePage(page: Page, chapter: Chapter) {
		if (
			!this.userTokenService.hasValidAccessTokenSignal() &&
			!this.userTokenService.hasValidRefreshToken
		) {
			this.modalNotificationService.show(
				'Entre para salvar páginas',
				'As páginas salvas ficam na sua conta.',
				[
					{ label: 'Cancelar', type: 'secondary' },
					{
						label: 'Entrar',
						type: 'primary',
						callback: () =>
							this.router.navigate(['/auth/login'], {
								queryParams: { returnUrl: this.router.url },
							}),
					},
				],
			);
			return;
		}

		const save = async (
			comment: string,
			isPublic: boolean,
		): Promise<string | null> => {
			if (!page.id) return 'ID da página não encontrado.';
			try {
				await lastValueFrom(
					this.savedPagesService.savePage({
						pageId: page.id,
						chapterId: chapter.id,
						bookId: chapter.bookId,
						comment,
						isPublic,
					}),
				);
			} catch (err) {
				console.error('Error saving page', err);
				return err instanceof HttpErrorResponse && err.status === 400
					? 'Esta página já está salva.'
					: 'Não foi possível salvar a página. Tente de novo.';
			}
			// The user may have closed this dialog and opened another one.
			if (
				this.notificationService.modal()?.componentData ===
				componentData
			) {
				this.modalNotificationService.close();
			}
			this.notificationService.success('Página salva com sucesso!');
			return null;
		};

		const componentData = {
			title: 'Salvar página',
			message: 'A nota é opcional.',
			placeholder: 'Cena importante…',
			fieldLabel: 'Nota',
			maxLength: 1000,
			confirmLabel: 'Salvar',
			showIsPublicToggle: true,
			close: (comment: string | null, isPublic = false) => {
				if (comment !== null) return save(comment, isPublic);
				this.modalNotificationService.close();
				return undefined;
			},
		};

		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: PromptModalComponent,
			componentData,
			useBackdrop: true,
			backdropOpacity: 0.65,
			size: 'small',
			closeButton: false,
		});
	}
}
