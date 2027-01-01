import {
	createComponent,
	createEnvironmentInjector,
	EnvironmentInjector,
	signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	ActivatedRoute,
	Navigation,
	NavigationStart,
	Router,
} from '@angular/router';
import { ScrollRestorationService } from '@core/services/browser/scroll-restoration.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { BOOKS_LAYOUT_COOKIE } from '@core/tokens/books-layout-cookie.token';
import {
	BookService,
	ThrottledError,
} from '@features/books/services/book.service';
import { DownloadService } from '@features/books/services/download.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { BookList } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { BooksComponent } from './books.component';

describe('BooksComponent', () => {
	let component: BooksComponent;
	let fixture: ComponentFixture<BooksComponent>;
	let bookService: MockedObject<BookService>;
	let sensitiveContentService: MockedObject<SensitiveContentService>;

	beforeEach(async () => {
		const bookServiceSpy = {
			getBooksGraphQL: vi.fn().mockName('BookService.getBooksGraphQL'),
		};
		const sensitiveServiceSpy = {
			getContentAllow: vi
				.fn()
				.mockName('SensitiveContentService.getContentAllow'),
			setContentAllow: vi
				.fn()
				.mockName('SensitiveContentService.setContentAllow'),
			getSensitiveContent: vi
				.fn()
				.mockName('SensitiveContentService.getSensitiveContent'),
		};
		sensitiveServiceSpy.getSensitiveContent.mockReturnValue(of([]));
		(sensitiveServiceSpy as any).allowContentSignal = signal([]);

		const tagsServiceSpy = {
			getTags: vi.fn().mockName('TagsService.getTags'),
		};
		tagsServiceSpy.getTags.mockReturnValue(of([]));
		(tagsServiceSpy as any).excludedTagsSignal = signal([]);

		const networkStatusSpy = {
			isOffline: vi.fn().mockName('NetworkStatusService.isOffline'),
		};
		networkStatusSpy.isOffline.mockReturnValue(false);

		await TestBed.configureTestingModule({
			imports: [BooksComponent, SharedTestingModule],
			providers: [
				{ provide: BookService, useValue: bookServiceSpy },
				{
					provide: SensitiveContentService,
					useValue: sensitiveServiceSpy,
				},
				{ provide: TagsService, useValue: tagsServiceSpy },
				{ provide: NetworkStatusService, useValue: networkStatusSpy },
				{
					provide: ActivatedRoute,
					useValue: {
						queryParams: of({}),
						snapshot: { queryParams: {} },
					},
				},
			],
		}).compileComponents();

		fixture = TestBed.createComponent(BooksComponent);
		component = fixture.componentInstance;
		bookService = TestBed.inject(BookService) as MockedObject<BookService>;
		sensitiveContentService = TestBed.inject(
			SensitiveContentService,
		) as MockedObject<SensitiveContentService>;

		sensitiveContentService.getContentAllow.mockReturnValue([]);
		bookService.getBooksGraphQL.mockReturnValue(
			of({
				data: [],
				page: 1,
				lastPage: 1,
			}),
		);
	});

	it('should create', () => {
		fixture.detectChanges();
		expect(component).toBeTruthy();
	});

	it('should use fallback sensitive content when no query params are provided', () => {
		sensitiveContentService.getContentAllow.mockReturnValue(['explicit']);

		fixture.detectChanges(); // Trigger ngOnInit

		expect(bookService.getBooksGraphQL).toHaveBeenCalledWith(
			expect.objectContaining({
				sensitiveContent: ['safe', 'explicit'],
			}),
			expect.any(Array),
		);
	});

	it('should only include "safe" when no sensitive content is allowed', () => {
		sensitiveContentService.getContentAllow.mockReturnValue([]);

		fixture.detectChanges(); // Trigger ngOnInit

		expect(bookService.getBooksGraphQL).toHaveBeenCalledWith(
			expect.objectContaining({
				sensitiveContent: ['safe'],
			}),
			expect.any(Array),
		);
	});

	it('should leave no cover URL behind when the reader leaves before the downloads are read', async () => {
		let finishRead!: (books: any[]) => void;
		vi.spyOn(
			TestBed.inject(DownloadService),
			'getAllBooks',
		).mockReturnValue(
			new Promise((resolve) => {
				finishRead = resolve;
			}),
		);
		const created = vi.spyOn(URL, 'createObjectURL');
		component.viewMode = 'offline';
		const loading = component.loadOfflineBooks();

		fixture.destroy();
		finishRead([{ id: 'b1', title: 'Livro', cover: new Blob() }]);
		await loading;

		expect(created).not.toHaveBeenCalled();
	});

	describe('with books', () => {
		const page = (page: number) =>
			of({
				data: [1, 2].map((n) => ({
					id: `p${page}-b${n}`,
					title: `Livro ${n}`,
					description: `Sinopse ${n}`,
				})) as BookList[],
				page,
				lastPage: 9,
			});
		const element = () => fixture.nativeElement as HTMLElement;

		beforeEach(() => {
			localStorage.removeItem('@gatuno/books-layout');
			localStorage.removeItem('@gatuno/book-list-settings');
			bookService.getBooksGraphQL.mockImplementation((filter) =>
				page(filter.page ?? 1),
			);
		});

		afterEach(() => {
			localStorage.removeItem('@gatuno/books-layout');
			localStorage.removeItem('@gatuno/book-list-settings');
			// biome-ignore lint/suspicious/noDocumentCookie: removes what the component wrote
			document.cookie = 'books-layout=; path=/; max-age=0';
		});

		it('links to the other pages and marks the current one', () => {
			fixture.detectChanges();

			const links = [
				...element().querySelectorAll<HTMLAnchorElement>('nav a'),
			];
			expect(links.map((link) => link.textContent)).toEqual([
				'1',
				'2',
				'3',
				'9',
			]);
			expect(links[1].getAttribute('href')).toContain('page=2');
			expect(links[1].getAttribute('aria-label')).toBe('Página 2');
			expect(
				links.map((link) => link.getAttribute('aria-current')),
			).toEqual(['page', null, null, null]);
		});

		it('has no page links with a single page or with infinite scroll', () => {
			localStorage.setItem(
				'@gatuno/book-list-settings',
				'{"listMode":"infinite-scroll","limit":20}',
			);
			fixture.detectChanges();

			expect(element().querySelector('nav')).toBeNull();
			expect(element().querySelector('.scroll-anchor')).not.toBeNull();
		});

		it('switches to the list without asking for the books again', () => {
			fixture.detectChanges();
			const requests = vi.mocked(bookService.getBooksGraphQL).mock.calls
				.length;

			element()
				.querySelector<HTMLButtonElement>('[aria-label="Lista"]')
				?.click();
			fixture.detectChanges();

			expect(
				vi.mocked(bookService.getBooksGraphQL).mock.calls.length,
			).toBe(requests);
			expect(element().querySelector('.summary')?.textContent).toBe(
				'Sinopse 1',
			);
			expect(localStorage.getItem('@gatuno/books-layout')).toBe('list');
		});

		describe('choosing how to go through the list', () => {
			const button = (label: string) =>
				element().querySelector<HTMLButtonElement>(
					`[aria-label="${label}"]`,
				);
			const choose = (label: string) => {
				button(label)?.click();
				fixture.detectChanges();
			};
			const shownBooks = () => component.books.map((book) => book.id);
			const savedMode = () =>
				JSON.parse(
					localStorage.getItem('@gatuno/book-list-settings') ?? '{}',
				);

			it('changes to continuous scroll and keeps the choice and the books', () => {
				fixture.detectChanges();
				const requests = bookService.getBooksGraphQL.mock.calls.length;

				choose('Rolagem contínua');

				expect(element().querySelector('nav')).toBeNull();
				expect(
					element().querySelector('.scroll-anchor'),
				).not.toBeNull();
				expect(
					button('Rolagem contínua')?.getAttribute('aria-pressed'),
				).toBe('true');
				expect(savedMode()).toEqual({
					listMode: 'infinite-scroll',
					limit: 20,
				});
				expect(bookService.getBooksGraphQL.mock.calls.length).toBe(
					requests,
				);
			});

			it('loads the next books when the reader gets to the end of the list', async () => {
				fixture.detectChanges();
				document.body.append(element());

				choose('Rolagem contínua');
				element().querySelector('.scroll-anchor')?.scrollIntoView();

				await vi.waitFor(() =>
					expect(shownBooks()).toEqual(
						expect.arrayContaining(['p1-b1', 'p2-b1']),
					),
				);
			});

			it('goes back to the first page of books, and not to all that were loaded', () => {
				localStorage.setItem(
					'@gatuno/book-list-settings',
					'{"listMode":"infinite-scroll","limit":20}',
				);
				fixture.detectChanges();
				component.loadMore();

				choose('Páginas');

				expect(shownBooks()).toEqual(['p1-b1', 'p1-b2']);
				expect(
					element().querySelector('[aria-current]')?.textContent,
				).toBe('1');
			});

			it('starts the continuous scroll from the first book of the list', () => {
				const route = TestBed.inject(ActivatedRoute);
				route.queryParams = of({ page: '3' });
				route.snapshot.queryParams = { page: '3' };
				const navigate = vi
					.spyOn(TestBed.inject(Router), 'navigate')
					.mockResolvedValue(true);
				fixture.detectChanges();

				choose('Rolagem contínua');

				expect(navigate).toHaveBeenCalledWith(
					[],
					expect.objectContaining({
						queryParams: { page: 1 },
						queryParamsHandling: 'merge',
					}),
				);
			});
		});

		it('tells the server which layout was chosen', () => {
			fixture.detectChanges();

			component.setBookOptions('cover');

			expect(document.cookie).toContain('books-layout=cover');
		});

		it('renders the layout of the cookie when there is no localStorage', () => {
			const server = createComponent(BooksComponent, {
				environmentInjector: createEnvironmentInjector(
					[{ provide: BOOKS_LAYOUT_COOKIE, useValue: 'list' }],
					TestBed.inject(EnvironmentInjector),
				),
			});
			server.changeDetectorRef.detectChanges();

			expect(
				server.location.nativeElement.querySelector('.books.list'),
			).not.toBeNull();
		});

		it('keeps the books of the previous pages while scrolling', () => {
			localStorage.setItem(
				'@gatuno/book-list-settings',
				'{"listMode":"infinite-scroll","limit":20}',
			);
			fixture.detectChanges();

			component.loadMore();
			fixture.detectChanges();

			expect(element().querySelectorAll('app-book-card').length).toBe(4);
		});

		const failure = () => throwError(() => new Error('API down'));
		const retryButton = () =>
			element().querySelector<HTMLButtonElement>('[role="alert"] button');
		const whenRendered = async () => {
			fixture.detectChanges();
			await fixture.whenStable();
		};
		const infiniteScroll = () =>
			localStorage.setItem(
				'@gatuno/book-list-settings',
				'{"listMode":"infinite-scroll","limit":20}',
			);

		it('says that loading failed and tries again', async () => {
			bookService.getBooksGraphQL.mockImplementation(failure);
			fixture.detectChanges();

			expect(element().querySelector('[role="alert"]')).not.toBeNull();
			expect(element().textContent).not.toContain(
				'Nenhum livro disponível',
			);

			bookService.getBooksGraphQL.mockImplementation(() => page(1));
			retryButton()?.click();
			await whenRendered();

			expect(element().querySelector('[role="alert"]')).toBeNull();
			expect(element().querySelectorAll('app-book-card').length).toBe(2);
		});

		it('does not blame the connection when the API throttles', () => {
			bookService.getBooksGraphQL.mockReturnValue(
				throwError(() => new ThrottledError()),
			);
			fixture.detectChanges();

			const alert = element().querySelector('[role="alert"]');
			expect(alert?.textContent).toContain('Muitos pedidos');
			expect(alert?.textContent).not.toContain('conexão');
		});

		it('ignores the answer of a page the reader already left', () => {
			fixture.detectChanges();
			const slow = new Subject<any>();
			bookService.getBooksGraphQL.mockReturnValueOnce(slow);
			component.loadBooks();
			bookService.getBooksGraphQL.mockImplementation(() => page(3));
			component.loadBooks();

			slow.next({ data: [], page: 2, lastPage: 3 });

			expect(component.currentPage).toBe(3);
			expect(component.books.length).toBe(2);
		});

		it('keeps the books when a further page fails, and retries that page', async () => {
			infiniteScroll();
			fixture.detectChanges();
			bookService.getBooksGraphQL.mockImplementation(failure);
			component.loadMore();
			fixture.detectChanges();

			expect(element().querySelectorAll('app-book-card').length).toBe(2);
			expect(retryButton()).not.toBeNull();

			component.loadMore();
			bookService.getBooksGraphQL.mockImplementation((filter) =>
				page(filter.page ?? 1),
			);
			retryButton()?.click();
			await whenRendered();

			expect(component.books.map((book) => book.id)).toEqual([
				'p1-b1',
				'p1-b2',
				'p2-b1',
				'p2-b2',
			]);
		});

		describe('changing page', () => {
			let info: unknown;
			let navigationTrigger: 'imperative' | 'popstate';
			let list: HTMLElement;
			let scrolled: Mock;

			const navigate = async (url: string) => {
				const router = TestBed.inject(Router);
				vi.spyOn(router, 'currentNavigation').mockReturnValue({
					extras: { info },
				} as Navigation);
				(router.events as Subject<unknown>).next(
					new NavigationStart(2, url, navigationTrigger),
				);
				component.loadBooks();
				await whenRendered();
			};

			beforeEach(() => {
				document.body.append(element());
				fixture.detectChanges();
				list = element().querySelector('.list') as HTMLElement;
				scrolled = vi
					.spyOn(list, 'scrollIntoView')
					.mockReturnValue(undefined);
				info = undefined;
				navigationTrigger = 'imperative';
			});

			it('shows the start of the list and moves the focus to it', async () => {
				info = 'books-page-change';
				await navigate('/books?page=2');

				expect(scrolled).toHaveBeenCalled();
				expect(document.activeElement).toBe(list);
			});

			it('leaves the focus and the scroll alone when a filter changes', async () => {
				await navigate('/books?search=a');

				expect(scrolled).not.toHaveBeenCalled();
				expect(document.activeElement).not.toBe(list);
			});

			it('returns to where the page was when going back', async () => {
				const scroll = TestBed.inject(ScrollRestorationService);
				vi.spyOn(scroll, 'get').mockImplementation((key) =>
					key === 'books-list/books?page=1' ? { scrollY: 700 } : null,
				);
				const restore = vi
					.spyOn(scroll, 'restoreAfterRender')
					.mockReturnValue(undefined);

				navigationTrigger = 'popstate';
				await navigate('/books?page=1');

				expect(restore).toHaveBeenCalledWith(700);
				expect(scrolled).not.toHaveBeenCalled();
			});
		});
	});
});
