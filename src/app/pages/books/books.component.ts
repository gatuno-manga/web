import { isPlatformBrowser } from '@angular/common';
import {
	AfterViewInit,
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
	ActivatedRoute,
	NavigationStart,
	Router,
	RouterModule,
} from '@angular/router';
import { CookieService } from '@core/services/auth/cookie.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import {
	ScrollRestorationService,
	ScrollRestorationState,
} from '@core/services/browser/scroll-restoration.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { LocalStorageService } from '@core/services/storage/local-storage.service';
import { BOOKS_LAYOUT_COOKIE } from '@core/tokens/books-layout-cookie.token';
import { BookCardLayout } from '@features/books/components/book-card/book-card.component';
import { BookFilterComponent } from '@features/books/components/book-filter/book-filter.component';
import { BookGridComponent } from '@features/books/components/book-grid/book-grid.component';
import {
	BookService,
	ThrottledError,
} from '@features/books/services/book.service';
import { DownloadService } from '@features/books/services/download.service';
import { RandomBookService } from '@features/books/services/random-book.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import {
	BookFilterInput,
	BookList,
	BookPageOptions,
	ScrapingStatus,
	TypeBook,
} from '@models/book.models';
import {
	BookListSettings,
	DEFAULT_BOOK_LIST_SETTINGS,
} from '@models/settings.models';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SelectCycleComponent } from '@ui/atoms/select/select-cycle.component';
import { distinctUntilChanged, Subscription } from 'rxjs';

const LIST_FIELDS = [
	'id',
	'title',
	'description',
	'originalLanguageCode',
	'cover',
];

interface BookQueryParams {
	page?: string;
	mode?: string;
	type?: TypeBook | TypeBook[];
	tags?: string | string[];
	tagsLogic?: 'and' | 'or';
	excludeTags?: string | string[];
	excludeTagsLogic?: 'and' | 'or';
	authors?: string | string[];
	authorsLogic?: 'and' | 'or';
	publication?: string;
	publicationOperator?: 'eq' | 'gt' | 'lt' | 'gte' | 'lte';
	orderBy?: 'title' | 'createdAt' | 'updatedAt' | 'publication';
	order?: 'ASC' | 'DESC';
	search?: string;
	sensitiveContent?: string | string[];
}

@Component({
	selector: 'app-books',
	standalone: true,
	imports: [
		RouterModule,
		ButtonComponent,
		SelectCycleComponent,
		BookFilterComponent,
		BookGridComponent,
	],
	templateUrl: './books.component.html',
	styleUrl: './books.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BooksComponent implements OnInit, OnDestroy, AfterViewInit {
	private localStorage = inject(LocalStorageService);
	private cookieService = inject(CookieService);
	private readonly layoutCookie = inject(BOOKS_LAYOUT_COOKIE, {
		optional: true,
	});
	private bookService = inject(BookService);
	private router = inject(Router);
	private route = inject(ActivatedRoute);
	private metaService = inject(MetaDataService);
	private downloadService = inject(DownloadService);
	private sensitiveContentService = inject(SensitiveContentService);
	private tagsService = inject(TagsService);
	private modalService = inject(ModalNotificationService);
	private randomBookService = inject(RandomBookService);
	private networkStatus = inject(NetworkStatusService);
	private ngZone = inject(NgZone);
	private scrollRestoration = inject(ScrollRestorationService);
	private readonly platformId = inject(PLATFORM_ID);
	private readonly isBrowser = isPlatformBrowser(this.platformId);
	private destroyRef = inject(DestroyRef);
	private readonly injector = inject(Injector);

	/** Key used to store/retrieve scroll position in sessionStorage */
	private readonly scrollKey = 'books-list';
	/** Pending scroll/page state to restore after books are rendered */
	private pendingRestoreState: ScrollRestorationState | null = null;
	/** Debounce timer for scroll position saving */
	private scrollSaveTimer: ReturnType<typeof setTimeout> | null = null;
	/** Flag to throttle scroll events via requestAnimationFrame */
	private isScrollScheduled = false;
	/** Bound scroll handler so it can be removed on destroy */
	private lastScrollY = 0;
	private readonly onScroll = (event: Event) => {
		if (this.isScrollScheduled) return;
		this.isScrollScheduled = true;
		requestAnimationFrame(() => {
			const target = event.target as HTMLElement | Document;
			this.lastScrollY =
				target instanceof Document
					? window.scrollY
					: (target as HTMLElement).scrollTop;
			this.scheduleScrollSave();
			this.isScrollScheduled = false;
		});
	};
	private routerEventsSub?: Subscription;
	private booksRequest?: Subscription;

	constructor() {
		// Re-load books when global filters change (sensitive content / excluded tags).
		//
		// WHY effectRunCount instead of an `initialized` class field:
		// The Angular effect() ALWAYS executes once on init to register signal
		// dependencies. route.queryParams emits SYNCHRONOUSLY on subscribe (inside
		// ngOnInit), so by the time the effect() runs its first tick (next CD cycle),
		// any class-level `initialized` flag would already be `true` — causing a
		// duplicate load. A closure-local counter is deterministic: run 1 is always
		// the dependency-registration run, run 2+ are genuine signal changes.
		let effectRunCount = 0;
		effect(() => {
			this.sensitiveContentService.allowContentSignal();
			this.tagsService.excludedTagsSignal();

			if (effectRunCount++ === 0) return; // skip first (dependency-tracking) run

			this.ngZone.run(() => {
				this.loadBooks();
			});
		});
	}

	books: BookList[] = [];
	currentPage = 1;
	lastPage = 1;
	hasNextPage = false;
	pagesToShow: number[] = [];
	isLoading = signal(true);
	hasError = signal(false);
	isThrottled = signal(false);
	/** Marks the navigations made by the page links, to tell them from filter changes. */
	protected readonly pageChange = 'books-page-change';
	private readonly list = viewChild<ElementRef<HTMLElement>>('list');
	/** What takes the focus when the load ends: the list or the card at an index. */
	private focusAfterLoad: 'list' | number | null = null;
	bookOptions: BookCardLayout = 'grid';
	viewMode: 'online' | 'offline' = 'online';
	isOfflineMode = false;
	filterOptions: BookPageOptions = {};
	listSettings: BookListSettings = DEFAULT_BOOK_LIST_SETTINGS;
	private coverUrls: string[] = [];
	private observer: IntersectionObserver | null = null;

	private _scrollAnchor?: ElementRef;
	@ViewChild('scrollAnchor') set scrollAnchor(element:
		| ElementRef
		| undefined,) {
		this._scrollAnchor = element;
		if (element && this.observer) {
			this.observer.disconnect();
			this.observer.observe(element.nativeElement);
		}
	}

	get scrollAnchor(): ElementRef | undefined {
		return this._scrollAnchor;
	}

	selectList = [
		{
			icon: 'grid',
			label: 'Grade',
			value: 'grid',
			checked: () => this.setBookOptions('grid'),
		},
		{
			icon: 'list',
			label: 'Lista',
			value: 'list',
			checked: () => this.setBookOptions('list'),
		},
		{
			icon: 'image',
			label: 'Capas',
			value: 'cover',
			checked: () => this.setBookOptions('cover'),
		},
	];

	listModeList = [
		{
			icon: 'file',
			label: 'Páginas',
			value: 'pagination',
			checked: () => this.setListMode('pagination'),
		},
		{
			icon: 'infinity',
			label: 'Rolagem contínua',
			value: 'infinite-scroll',
			checked: () => this.setListMode('infinite-scroll'),
		},
	];

	viewModeList = [
		{
			icon: 'globe',
			label: 'Online',
			checked: () => this.toggleViewMode('online'),
		},
		{
			icon: 'download',
			label: 'Baixados',
			checked: () => this.toggleViewMode('offline'),
		},
	];

	ngOnInit() {
		this.listSettings =
			this.localStorage.get<BookListSettings>('book-list-settings') ||
			DEFAULT_BOOK_LIST_SETTINGS;

		const savedLayout =
			this.localStorage.get('books-layout') ?? this.layoutCookie;
		if (
			savedLayout === 'grid' ||
			savedLayout === 'list' ||
			savedLayout === 'cover'
		) {
			this.bookOptions = savedLayout;
			this.saveLayoutCookie();
		}

		this.restoreScrollIfNeeded();

		this.routerEventsSub = this.router.events.subscribe((event) => {
			if (event instanceof NavigationStart) {
				this.saveScrollPosition();
				this.focusAfterLoad =
					this.router.currentNavigation()?.extras.info ===
					this.pageChange
						? 'list'
						: null;
				// Below 1200px <main> scrolls, and the browser does not restore it.
				this.pendingRestoreState =
					event.navigationTrigger === 'popstate'
						? this.scrollRestoration.get(this.pageKey(event.url))
						: null;
			}
		});

		this.route.queryParams
			.pipe(
				distinctUntilChanged(
					(a, b) => JSON.stringify(a) === JSON.stringify(b),
				),
				takeUntilDestroyed(this.destroyRef),
			)
			.subscribe((rawParams) => {
				const params = rawParams as BookQueryParams;
				const pageFromUrl = params.page
					? Number.parseInt(params.page, 10)
					: 1;

				if (
					this.listSettings.listMode === 'infinite-scroll' &&
					(!params.page || pageFromUrl === 1)
				) {
					this.books = [];
				}

				this.currentPage = pageFromUrl > 0 ? pageFromUrl : 1;

				this.isOfflineMode = this.networkStatus.isOffline();

				if (this.isOfflineMode) {
					this.viewMode = 'offline';
				} else {
					if (params.mode === 'offline') {
						this.viewMode = 'offline';
					} else {
						this.viewMode = 'online';
					}
				}

				const filters: BookPageOptions = {
					page: this.currentPage,
					limit: this.listSettings.limit,
				};

				// Only apply these filters in online mode
				if (this.viewMode === 'online') {
					if (params.type)
						filters.type = Array.isArray(params.type)
							? params.type
							: [params.type];
					if (params.tags)
						filters.tags = Array.isArray(params.tags)
							? params.tags
							: [params.tags];
					if (params.tagsLogic) filters.tagsLogic = params.tagsLogic;
					if (params.excludeTags)
						filters.excludeTags = Array.isArray(params.excludeTags)
							? params.excludeTags
							: [params.excludeTags];
					if (params.excludeTagsLogic)
						filters.excludeTagsLogic = params.excludeTagsLogic;
					if (params.authors)
						filters.authors = Array.isArray(params.authors)
							? params.authors
							: [params.authors];
					if (params.authorsLogic)
						filters.authorsLogic = params.authorsLogic;
					if (params.publication)
						filters.publication = Number.parseInt(
							params.publication,
							10,
						);
					if (params.publicationOperator)
						filters.publicationOperator =
							params.publicationOperator;
					if (params.orderBy) filters.orderBy = params.orderBy;
					if (params.order) filters.order = params.order;
				}

				// These filters work in both modes
				if (params.search) filters.search = params.search;
				if (params.sensitiveContent)
					filters.sensitiveContent = Array.isArray(
						params.sensitiveContent,
					)
						? params.sensitiveContent
						: [params.sensitiveContent];

				this.filterOptions = filters;

				this.loadBooks();
			});
		this.setMetaData();
	}

	ngOnDestroy() {
		if (this.isBrowser) {
			window.removeEventListener('scroll', this.onScroll, {
				capture: true,
			} as EventListenerOptions);
		}
		if (this.scrollSaveTimer !== null) {
			clearTimeout(this.scrollSaveTimer);
		}
		this.routerEventsSub?.unsubscribe();
		this.booksRequest?.unsubscribe();
		this.clearCoverUrls();
		if (this.observer) {
			this.observer.disconnect();
		}
	}

	ngAfterViewInit() {
		this.setupInfiniteScroll();
		if (!this.isBrowser) return;
		// Listen to scroll events to continuously save the position.
		// We use a native listener (outside NgZone) to avoid triggering
		// unnecessary change detection on every scroll event.
		// Use capture: true to catch scroll events from <main> or any inner container
		this.ngZone.runOutsideAngular(() => {
			window.addEventListener('scroll', this.onScroll, {
				passive: true,
				capture: true,
			});
		});
	}

	/**
	 * Schedules a debounced save of the current scroll position.
	 * Using debounce (150ms) avoids writing to sessionStorage on every pixel scrolled.
	 */
	private scheduleScrollSave(): void {
		if (this.scrollSaveTimer !== null) {
			clearTimeout(this.scrollSaveTimer);
		}
		this.scrollSaveTimer = setTimeout(() => {
			this.saveScrollPosition();
			this.scrollSaveTimer = null;
		}, 150);
	}

	/**
	 * Persists the current scroll position (and infinite-scroll page state)
	 * so it can be restored when the user navigates back.
	 */
	private saveScrollPosition(): void {
		if (this.pendingRestoreState) return;
		const extra: Partial<ScrollRestorationState> = {
			scrollY: this.lastScrollY,
		};
		if (this.listSettings.listMode === 'infinite-scroll') {
			extra.infiniteScrollPage = this.currentPage;
		}
		this.scrollRestoration.save(this.scrollKey, extra);
		this.scrollRestoration.save(this.pageKey(this.router.url), extra);
	}

	private pageKey(url: string): string {
		return `${this.scrollKey}${url}`;
	}

	/**
	 * Checks if there is a saved scroll position and, if so, schedules
	 * it to be applied after the initial book load completes.
	 *
	 * For infinite-scroll mode: when multiple pages were loaded previously,
	 * we trigger sequential page loads until we reach the saved page count,
	 * then restore the scroll position.
	 */
	private restoreScrollIfNeeded(): void {
		const state = this.scrollRestoration.get(this.scrollKey);
		if (!state || state.scrollY <= 0) return;

		// Save the state. The actual loading of additional pages and scrolling
		// will be handled by applyPendingScrollRestore() after each loadBooks()
		// completes, ensuring we don't have overlapping requests.
		this.pendingRestoreState = state;
	}

	/**
	 * Sequentially loads pages from (currentPage + 1) up to targetPage,
	 * used exclusively during scroll restoration in infinite-scroll mode.
	 */
	private loadPagesUpTo(targetPage: number): void {
		if (this.currentPage >= targetPage) return;
		this.currentPage++;
		this.loadBooks();
		// The next iteration is triggered from applyPendingScrollRestore once
		// isLoading becomes false — we check hasNextPage there instead of
		// calling this recursively, to avoid blocking the event loop.
	}

	setupInfiniteScroll() {
		if (this.listSettings.listMode !== 'infinite-scroll') return;

		if (this.observer) {
			this.observer.disconnect();
		}

		this.observer = new IntersectionObserver(
			(entries) => {
				if (
					entries[0].isIntersecting &&
					!this.isLoading() &&
					this.hasNextPage &&
					// Don't let the observer fire during scroll restoration;
					// page loading is driven by applyPendingScrollRestore instead.
					!this.pendingRestoreState
				) {
					this.ngZone.run(() => {
						this.loadMore();
					});
				}
			},
			{
				threshold: 0.1,
				rootMargin: '200px',
			},
		);

		if (this.scrollAnchor) {
			this.observer.observe(this.scrollAnchor.nativeElement);
		}
	}

	loadMore() {
		if (this.isLoading() || this.hasError() || !this.hasNextPage) return;
		this.currentPage++;
		this.loadBooks();
	}

	clearCoverUrls() {
		for (const url of this.coverUrls) {
			URL.revokeObjectURL(url);
		}
		this.coverUrls = [];
	}

	setMetaData() {
		this.metaService.setMetaData({
			title: 'Livros',
			description:
				'Navegue por nossa coleção de livros. Encontre títulos por gênero, autor e mais.',
		});
	}

	setBookOptions(option: BookCardLayout) {
		this.bookOptions = option;
		this.localStorage.set('books-layout', option);
		this.saveLayoutCookie();
	}

	setListMode(listMode: BookListSettings['listMode']) {
		if (this.listSettings.listMode === listMode) return;

		this.listSettings = { ...this.listSettings, listMode };
		this.localStorage.set('book-list-settings', this.listSettings);

		this.observer?.disconnect();
		this.observer = null;
		this.setupInfiniteScroll();

		this.returnToFirstPage();
	}

	/** Each mode shows other books from the second page on, but the same first ones. */
	private returnToFirstPage() {
		if (this.currentPage === 1) return;

		const pageInUrl = this.route.snapshot.queryParams['page'] ?? '1';
		if (pageInUrl !== '1') {
			this.router.navigate([], {
				relativeTo: this.route,
				queryParams: { page: 1 },
				queryParamsHandling: 'merge',
			});
			return;
		}
		this.currentPage = 1;
		this.loadBooks();
	}

	/** Lets the server render the saved layout, instead of a grid that changes on hydration. */
	private saveLayoutCookie() {
		this.cookieService.set('books-layout', this.bookOptions, false);
	}

	toggleViewMode(mode: 'online' | 'offline') {
		if (this.viewMode === mode) return;

		if (mode === 'online' && this.networkStatus.isOffline()) {
			this.modalService.show(
				'Você está sem internet',
				'Só os capítulos baixados abrem agora.',
				[{ label: 'Entendi', type: 'primary' }],
				'warning',
			);
			return;
		}

		this.router.navigate([], {
			relativeTo: this.route,
			queryParams: {
				...this.route.snapshot.queryParams,
				mode: mode === 'online' ? null : 'offline',
				page: 1,
			},
			queryParamsHandling: 'merge',
		});
	}

	retry() {
		this.focusAfterLoad = this.books.length || 'list';
		this.loadBooks();
	}

	/** Loading may remove the control that had the focus, or leave it below the new page. */
	private moveFocusAfterLoad() {
		const target = this.focusAfterLoad;
		if (target === null) return;
		this.focusAfterLoad = null;

		afterNextRender(
			() => {
				const list = this.list()?.nativeElement;
				if (target === 'list') {
					list?.scrollIntoView({
						block: 'start',
						behavior: 'instant',
					});
					list?.focus({ preventScroll: true });
					return;
				}
				const cards = [
					...(list?.querySelectorAll<HTMLElement>(
						'app-book-card a',
					) ?? []),
				];
				(cards[target] ?? cards.at(-1))?.focus({
					preventScroll: true,
				});
			},
			{ injector: this.injector },
		);
	}

	loadBooks() {
		this.booksRequest?.unsubscribe();
		this.isLoading.set(true);
		this.hasError.set(false);
		if (this.viewMode === 'offline') {
			this.loadOfflineBooks();
		} else {
			this.loadOnlineBooks();
		}
	}

	async loadOfflineBooks() {
		try {
			const offlineBooks = await this.downloadService.getAllBooks();
			if (this.destroyRef.destroyed) return;

			let filtered = offlineBooks;
			if (this.filterOptions.search) {
				const search = this.filterOptions.search.toLowerCase();
				filtered = filtered.filter((b) =>
					b.title.toLowerCase().includes(search),
				);
			}

			let allowedSensitiveContent = this.filterOptions.sensitiveContent;
			if (!allowedSensitiveContent) {
				allowedSensitiveContent =
					this.sensitiveContentService.getContentAllow();
			}

			const allowedSet = new Set(allowedSensitiveContent);

			filtered = filtered.filter((b) => {
				if (!b.sensitiveContent || b.sensitiveContent.length === 0)
					return true;
				return b.sensitiveContent.every((sc) =>
					allowedSet.has(sc.name),
				);
			});

			const total = filtered.length;
			const limit = this.filterOptions.limit || 20;
			const page = this.currentPage;
			const start = (page - 1) * limit;
			const end = start + limit;
			const paginated = filtered.slice(start, end);

			if (
				this.listSettings.listMode !== 'infinite-scroll' ||
				this.currentPage === 1
			) {
				this.clearCoverUrls();
			}

			const newBooks = paginated.map((ob) => {
				const url = URL.createObjectURL(ob.cover);
				this.coverUrls.push(url);
				return {
					id: ob.id,
					title: ob.title,
					cover: url,
					tags: ob.tags || [],
					description: ob.description || '',
					scrapingStatus: ScrapingStatus.READY,
					publication: ob.publication,
					authors: ob.authors || [],
					totalChapters: ob.totalChapters,
					blurHash: ob.blurHash,
					dominantColor: ob.dominantColor,
				} as BookList;
			});

			if (
				this.listSettings.listMode === 'infinite-scroll' &&
				this.currentPage > 1
			) {
				this.books = [...this.books, ...newBooks];
			} else {
				this.books = newBooks;
			}

			this.lastPage = Math.ceil(total / limit) || 1;
			this.hasNextPage = this.currentPage < this.lastPage;
			this.pagesToShow = this.getPagesToShow();

			this.applyPendingScrollRestore();

			// Manually trigger a check if the anchor is visible after loading
			if (
				this.hasNextPage &&
				this.listSettings.listMode === 'infinite-scroll'
			) {
				setTimeout(() => {
					if (
						this.scrollAnchor &&
						!this.isLoading() &&
						this.hasNextPage
					) {
						const rect =
							this.scrollAnchor.nativeElement.getBoundingClientRect();
						const isInView = rect.top <= window.innerHeight + 200;
						if (isInView) this.loadMore();
					}
				}, 100);
			}
		} catch (err) {
			console.error('Error loading offline books:', err);
		} finally {
			this.isLoading.set(false);
			this.moveFocusAfterLoad();
		}
	}

	loadOnlineBooks() {
		let allowedSensitiveContent = this.filterOptions.sensitiveContent;

		if (!allowedSensitiveContent) {
			const allowedNames = this.sensitiveContentService.getContentAllow();
			allowedSensitiveContent =
				allowedNames.length > 0 ? ['safe', ...allowedNames] : ['safe'];
		}

		const gqlFilter: BookFilterInput = {
			page: this.currentPage,
			limit: this.listSettings.limit,
			search: this.filterOptions.search,
			sensitiveContent: allowedSensitiveContent,
			type: this.filterOptions.type?.map((t) => t.toUpperCase()),
			tags: this.filterOptions.tags,
			tagsLogic: this.filterOptions.tagsLogic?.toUpperCase() as
				| 'AND'
				| 'OR',
			excludeTags: this.filterOptions.excludeTags,
			excludeTagsLogic:
				this.filterOptions.excludeTagsLogic?.toUpperCase() as
					| 'AND'
					| 'OR',
			authors: this.filterOptions.authors,
			authorsLogic: this.filterOptions.authorsLogic?.toUpperCase() as
				| 'AND'
				| 'OR',
			publication: this.filterOptions.publication,
			publicationOperator:
				this.filterOptions.publicationOperator?.toUpperCase() as
					| 'EQ'
					| 'GT'
					| 'GTE'
					| 'LT'
					| 'LTE',
			orderBy: this.filterOptions.orderBy
				?.replace(/[A-Z]/g, '_$&')
				.toUpperCase() as
				| 'CREATED_AT'
				| 'PUBLICATION'
				| 'TITLE'
				| 'UPDATED_AT',
			order: this.filterOptions.order,
		};

		const request = this.bookService.getBooksGraphQL(
			gqlFilter,
			LIST_FIELDS,
		);
		this.booksRequest = request.subscribe({
			next: (bookPage) => {
				const newBooks = bookPage.data;

				if (
					this.listSettings.listMode === 'infinite-scroll' &&
					this.currentPage > 1
				) {
					// Quando carregando mais no infinite scroll, apenas adicionamos
					this.books = [...this.books, ...newBooks];
				} else {
					// Substituímos a lista para garantir que as referências sejam novas
					this.books = [...newBooks];
				}

				this.currentPage = bookPage.page || this.currentPage;
				this.lastPage = bookPage.lastPage || 1;
				this.hasNextPage = this.currentPage < this.lastPage;
				this.pagesToShow = this.getPagesToShow();
				this.isLoading.set(false);
				this.moveFocusAfterLoad();

				this.applyPendingScrollRestore();

				// Manually trigger a check if the anchor is visible after loading
				if (
					this.hasNextPage &&
					this.listSettings.listMode === 'infinite-scroll'
				) {
					setTimeout(() => {
						if (
							this.scrollAnchor &&
							!this.isLoading() &&
							this.hasNextPage
						) {
							const rect =
								this.scrollAnchor.nativeElement.getBoundingClientRect();
							const isInView =
								rect.top <= window.innerHeight + 200;
							if (isInView) this.loadMore();
						}
					}, 100);
				}
			},
			error: (error: unknown) => {
				// The browser asks again, so the server leaves the placeholders.
				if (!this.isBrowser) return;

				if (this.listSettings.listMode !== 'infinite-scroll') {
					this.books = [];
				}
				this.isThrottled.set(error instanceof ThrottledError);
				this.hasError.set(true);
				this.isLoading.set(false);
				this.moveFocusAfterLoad();
			},
		});
	}

	/**
	 * If a scroll restore is pending and we are not loading more pages,
	 * applies it and clears the pending state.
	 *
	 * For infinite-scroll: if more pages still need loading before reaching
	 * the target, triggers the next page load instead of scrolling.
	 */
	private applyPendingScrollRestore(): void {
		if (!this.pendingRestoreState) return;
		if (this.isLoading()) return;

		const { scrollY, infiniteScrollPage } = this.pendingRestoreState;

		// In infinite-scroll mode, keep loading pages until we reach the target
		if (
			this.listSettings.listMode === 'infinite-scroll' &&
			infiniteScrollPage &&
			this.currentPage < infiniteScrollPage &&
			this.hasNextPage
		) {
			this.loadPagesUpTo(infiniteScrollPage);
			return;
		}

		this.pendingRestoreState = null;
		// Consume the saved state so it won't be re-applied on future visits
		this.scrollRestoration.consume(this.scrollKey);
		this.scrollRestoration.restoreAfterRender(scrollY);
	}

	getPagesToShow(): number[] {
		const pages = new Set<number>();
		pages.add(1);
		pages.add(this.lastPage);

		const range = 2;

		for (
			let i = this.currentPage - range;
			i <= this.currentPage + range;
			i++
		) {
			if (i > 1 && i < this.lastPage) {
				pages.add(i);
			}
		}

		return Array.from(pages).sort((a, b) => a - b);
	}

	selectListItem(): number {
		return this.selectList.findIndex(
			(item) => item.value === this.bookOptions,
		);
	}

	getListModeIndex(): number {
		return this.listModeList.findIndex(
			(item) => item.value === this.listSettings.listMode,
		);
	}

	getViewModeIndex(): number {
		return this.viewMode === 'online' ? 0 : 1;
	}

	onFiltersChange(filters: Partial<BookPageOptions>) {
		// Check if all filters are empty (clearing filters)
		const hasAnyFilter = Object.keys(filters).some((key) => {
			const value = filters[key as keyof BookPageOptions];
			if (value === undefined || value === null || value === '')
				return false;
			if (Array.isArray(value) && value.length === 0) return false;
			return true;
		});

		// If no filters, navigate with only page=1
		if (!hasAnyFilter) {
			this.router.navigate([], {
				relativeTo: this.route,
				queryParams: { page: 1 },
				queryParamsHandling: '',
			});
			return;
		}

		// Only keep filters that work in current mode
		const applicableFilters: Partial<BookPageOptions> = { page: 1 };

		// These filters work in both modes
		if (filters.search) applicableFilters.search = filters.search;
		if (filters.sensitiveContent)
			applicableFilters.sensitiveContent = filters.sensitiveContent;

		// These filters only work in online mode
		if (this.viewMode === 'online') {
			if (filters.type) applicableFilters.type = filters.type;
			if (filters.tags) {
				applicableFilters.tags = filters.tags;
				applicableFilters.tagsLogic = filters.tagsLogic;
			}
			if (filters.excludeTags) {
				applicableFilters.excludeTags = filters.excludeTags;
				applicableFilters.excludeTagsLogic = filters.excludeTagsLogic;
			}
			if (filters.authors) {
				applicableFilters.authors = filters.authors;
				applicableFilters.authorsLogic = filters.authorsLogic;
			}
			if (filters.publication) {
				applicableFilters.publication = filters.publication;
				applicableFilters.publicationOperator =
					filters.publicationOperator;
			}
			if (filters.orderBy) {
				applicableFilters.orderBy = filters.orderBy;
				applicableFilters.order = filters.order;
			}
		}

		const cleanParams = Object.fromEntries(
			Object.entries(applicableFilters).filter(
				([_, value]) =>
					value !== undefined &&
					value !== '' &&
					(Array.isArray(value) ? value.length > 0 : true),
			),
		);

		if (filters.random) {
			this.randomBookService.open(cleanParams);
		} else {
			this.router.navigate([], {
				relativeTo: this.route,
				queryParams: cleanParams,
				queryParamsHandling: '',
			});
		}
	}
}
