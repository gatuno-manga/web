import { makeStateKey, signal, TransferState } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { BookService } from '@features/books/services/book.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from '@features/reading/services/reading-progress.service';
import {
	BookSummary,
	Chapter,
	HomeBooksData,
	HomeBooksRequest,
} from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { HomeComponent } from './home.component';

const book = (id: string, data: Partial<BookSummary> = {}): BookSummary => ({
	id,
	title: `Livro ${id}`,
	description: `Sinopse ${id}`,
	cover: null,
	totalChapters: 10,
	chaptersPerLanguage: [{ language: 'pt-BR', count: 10 }],
	updatedAt: new Date(Date.now() - 2 * 3600000).toISOString(),
	...data,
});

const read = (bookId: string, minutesAgo: number): ReadingProgress => ({
	id: `guest_c-${bookId}`,
	chapterId: `c-${bookId}`,
	bookId,
	userId: 'guest',
	pageIndex: 0,
	updatedAt: new Date(Date.now() - minutesAgo * 60000),
});

const forgetHistory = () => {
	localStorage.removeItem('@gatuno/home-history');
	localStorage.removeItem('@gatuno/home-history-covers');
	document.documentElement.removeAttribute('data-home-history');
	document.documentElement.removeAttribute('style');
};

describe('HomeComponent', () => {
	let fixture: ComponentFixture<HomeComponent>;
	let element: HTMLElement;
	let bookService: MockedObject<BookService>;
	let chapterService: MockedObject<ChapterService>;
	let progressService: MockedObject<ReadingProgressService>;
	const allowContentSignal = signal<string[]>([]);
	const userIdSignal = signal<string | null>(null);

	const respond = (request: HomeBooksRequest): HomeBooksData => ({
		shelves: request.includeShelves
			? {
					latestUpdated: ['u1', 'u2'].map((id) => book(id)),
					recentlyAdded: [
						book('n1', { totalChapters: 72 }),
						book('n2', { totalChapters: 1 }),
					],
				}
			: null,
		continueReading: request.continueReadingIds.map((id) => book(id)),
		readStates: [],
	});

	/** `whenStable` would wait for the timer of the carousel. */
	const settle = async () => {
		for (let i = 0; i < 3; i++) {
			await new Promise((resolve) => setTimeout(resolve));
			fixture.detectChanges();
		}
	};
	const render = async () => {
		fixture = TestBed.createComponent(HomeComponent);
		element = fixture.nativeElement;
		fixture.detectChanges();
		await settle();
	};
	const text = (selector: string) =>
		element.querySelector(selector)?.textContent?.trim();
	const shelves = () =>
		[...element.querySelectorAll('.shelf:not([aria-hidden]) h2')].map(
			(title) => title.textContent,
		);
	const requests = () =>
		vi
			.mocked(bookService.getHomeBooksData)
			.mock.calls.map(([request]) => request);

	beforeEach(() => {
		forgetHistory();
		allowContentSignal.set([]);
		userIdSignal.set(null);

		bookService = {
			getHomeBooksData: vi.fn().mockName('BookService.getHomeBooksData'),
		} as unknown as MockedObject<BookService>;
		bookService.getHomeBooksData.mockImplementation((request) =>
			of(respond(request)),
		);
		chapterService = {
			getChaptersBatch: vi
				.fn()
				.mockName('ChapterService.getChaptersBatch'),
		} as unknown as MockedObject<ChapterService>;
		chapterService.getChaptersBatch.mockImplementation((ids) =>
			of(
				ids.map(
					(id): Chapter => ({
						id,
						title: '',
						originalUrl: '',
						bookId: '',
						bookTitle: '',
						totalChapters: 10,
						contentType: 'IMAGE' as Chapter['contentType'],
						index: 5,
						languageCode: 'pt-BR',
						pages: [
							{ index: '0', path: '' },
							{ index: '1', path: '' },
						],
					}),
				),
			),
		);
		progressService = {
			getAllProgress: vi
				.fn()
				.mockName('ReadingProgressService.getAllProgress'),
		} as unknown as MockedObject<ReadingProgressService>;
		progressService.getAllProgress.mockResolvedValue([]);

		TestBed.configureTestingModule({
			imports: [HomeComponent, SharedTestingModule],
			providers: [
				{ provide: BookService, useValue: bookService },
				{ provide: ChapterService, useValue: chapterService },
				{ provide: ReadingProgressService, useValue: progressService },
				{
					provide: SensitiveContentService,
					useValue: { allowContentSignal },
				},
				{
					provide: UserTokenService,
					useValue: {
						userIdSignal,
						get hasValidAccessToken() {
							return userIdSignal() !== null;
						},
					},
				},
			],
		});
	});

	afterEach(() => {
		fixture.destroy();
		forgetHistory();
	});

	describe('without a reading history', () => {
		it('features the latest updates and does not mention reading', async () => {
			await render();

			expect(text('app-featured-carousel h2')).toBe('Livro u1');
			expect(shelves()).toEqual([
				'Atualizações Recentes',
				'Novidades no Gatuno',
			]);
			expect(chapterService.getChaptersBatch).not.toHaveBeenCalled();
		});

		it('tells what changed in updates and the size of new books', async () => {
			await render();

			const metas = [...element.querySelectorAll('.meta')].map(
				(meta) => meta.textContent,
			);
			expect(metas).toEqual([
				'10 caps. · há 2 h',
				'10 caps. · há 2 h',
				'72 capítulos',
				'1 capítulo',
			]);
		});

		it('sends "Ver tudo" to the list in the order of the shelf', async () => {
			await render();

			const links = [
				...element.querySelectorAll('app-section-header a'),
			].map((link) => link.getAttribute('href'));
			expect(links).toEqual([
				'/books?orderBy=updatedAt&order=DESC',
				'/books?orderBy=createdAt&order=DESC',
			]);
		});
	});

	describe('with a reading history', () => {
		beforeEach(() => {
			progressService.getAllProgress.mockResolvedValue([
				read('old', 60),
				read('last', 1),
			]);
		});

		it('puts the last book read in the hero and the others in the shelf', async () => {
			localStorage.setItem('@gatuno/home-history', 'hero-and-shelf');
			await render();

			expect(element.querySelector('app-featured-carousel')).toBeNull();
			expect(text('app-home-hero h2')).toBe('Livro last');
			expect(text('app-home-hero .action--primary')).toBe(
				'Continuar lendo',
			);
			expect(shelves()[0]).toBe('Também em andamento');
			expect(text('.shelf .title a')).toBe('Livro old');
			expect(text('.shelf .meta')).toBe('Cap. 5 de 10');
		});

		it('skips a book that the API no longer returns', async () => {
			bookService.getHomeBooksData.mockImplementation((request) =>
				of({ ...respond(request), continueReading: [book('old')] }),
			);
			await render();

			expect(text('app-home-hero h2')).toBe('Livro old');
			expect(shelves()).not.toContain('Também em andamento');
		});

		it('asks which chapters were read only for signed-in readers', async () => {
			await render();
			expect(requests()[0].readStatesOf).toBeUndefined();

			fixture.destroy();
			userIdSignal.set('u1');
			bookService.getHomeBooksData.mockClear();
			await render();
			expect(requests()[0].readStatesOf).toBe('last');
		});

		it('still shows the hero when the chapters cannot be loaded', async () => {
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			chapterService.getChaptersBatch.mockReturnValue(
				throwError(() => new Error('offline')),
			);
			await render();

			expect(text('app-home-hero h2')).toBe('Livro last');
		});

		it('shows the covers without waiting for the chapters', async () => {
			const chapters = new Subject<Chapter[]>();
			chapterService.getChaptersBatch.mockReturnValue(chapters);
			await render();

			expect(text('app-home-hero h2')).toBe('Livro last');
			expect(text('.shelf .title a')).toBe('Livro old');
			chapters.complete();
		});

		it('shows the covers without waiting for the other shelves', async () => {
			const pending = new Subject<HomeBooksData>();
			bookService.getHomeBooksData.mockImplementation((request) =>
				request.includeShelves ? pending : of(respond(request)),
			);
			await render();

			expect(text('app-home-hero h2')).toBe('Livro last');
			pending.complete();
		});

		it('paints the remembered covers before the history is read', async () => {
			const cover = (id: string) => `https://cdn.test/${id}.webp`;
			bookService.getHomeBooksData.mockImplementation((request) =>
				of({
					...respond(request),
					continueReading: request.continueReadingIds.map((id) =>
						book(id, { cover: cover(id) }),
					),
				}),
			);
			await render();
			expect(
				element.querySelector('app-home-hero .fade-in'),
			).not.toBeNull();
			fixture.destroy();
			document.documentElement.removeAttribute('style');

			progressService.getAllProgress.mockReturnValue(
				new Promise(() => undefined),
			);
			fixture = TestBed.createComponent(HomeComponent);
			element = fixture.nativeElement;
			fixture.detectChanges();

			const painted = (selector: string) =>
				getComputedStyle(
					element.querySelector(
						`${selector} .placeholder`,
					) as Element,
				).backgroundImage;
			expect(painted('.hero-placeholder--reader')).toContain(
				cover('last'),
			);
			expect(painted('.shelf-placeholder--reader')).toContain(
				cover('old'),
			);
		});

		it('does not fade in a hero whose cover was already painted', async () => {
			const cover = 'https://cdn.test/last.webp';
			localStorage.setItem('@gatuno/home-history', 'hero-and-shelf');
			localStorage.setItem(
				'@gatuno/home-history-covers',
				JSON.stringify([cover]),
			);
			bookService.getHomeBooksData.mockImplementation((request) =>
				of({
					...respond(request),
					continueReading: [book('last', { cover })],
				}),
			);
			await render();

			expect(element.querySelector('app-home-hero img')).not.toBeNull();
			expect(element.querySelector('app-home-hero .fade-in')).toBeNull();
		});

		it('remembers the layout, to reserve its space on the next visit', async () => {
			await render();

			expect(localStorage.getItem('@gatuno/home-history')).toBe(
				'hero-and-shelf',
			);
		});
	});

	it('forgets the layout and the covers when there is no history anymore', async () => {
		localStorage.setItem('@gatuno/home-history', 'hero');
		localStorage.setItem('@gatuno/home-history-covers', '["a.webp"]');
		await render();

		expect(localStorage.getItem('@gatuno/home-history')).toBeNull();
		expect(localStorage.getItem('@gatuno/home-history-covers')).toBeNull();
	});

	describe('requests', () => {
		const useServerShelves = () => {
			const state = {
				books: respond({ includeShelves: true, continueReadingIds: [] })
					.shelves,
				filters: JSON.stringify([null, [], []]),
				loadedAt: Date.now(),
			};
			TestBed.inject(TransferState).set(
				makeStateKey<unknown>('home-shelves'),
				state,
			);
		};

		it('does not ask again for what the server has just rendered', async () => {
			useServerShelves();
			await render();

			expect(bookService.getHomeBooksData).not.toHaveBeenCalled();
			expect(shelves().length).toBe(2);
		});

		it('asks only for the history when the shelves came from the server', async () => {
			progressService.getAllProgress.mockResolvedValue([
				read('last', 1),
				read('old', 9),
			]);
			useServerShelves();
			await render();

			expect(requests().map((r) => r.includeShelves)).toEqual([false]);
			expect(shelves().at(-1)).toBe('Também em andamento');
		});

		it('asks again when the content filters differ from the server', async () => {
			useServerShelves();
			allowContentSignal.set(['gore']);
			await render();

			expect(requests().map((r) => r.includeShelves)).toEqual([true]);
		});
	});

	describe('while loading', () => {
		it('keeps what is on screen during a refetch', async () => {
			await render();
			const pending = new Subject<HomeBooksData>();
			bookService.getHomeBooksData.mockReturnValue(pending);

			allowContentSignal.set(['gore']);
			fixture.detectChanges();
			await new Promise((resolve) => setTimeout(resolve));
			fixture.detectChanges();

			expect(bookService.getHomeBooksData).toHaveBeenCalledTimes(2);
			expect(element.querySelector('.placeholder')).toBeNull();
			expect(text('app-featured-carousel h2')).toBe('Livro u1');
			pending.complete();
		});

		it('keeps what is on screen when a refetch fails', async () => {
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			await render();
			bookService.getHomeBooksData.mockReturnValue(
				throwError(() => new Error('offline')),
			);

			allowContentSignal.set(['gore']);
			await settle();

			expect(shelves().length).toBe(2);
			expect(element.querySelector('[role="alert"]')).toBeNull();
		});
	});

	it('explains a failure and recovers when trying again', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		bookService.getHomeBooksData.mockReturnValue(
			throwError(() => new Error('offline')),
		);
		await render();
		expect(text('[role="alert"] h2')).toBe(
			'Não foi possível carregar os livros',
		);

		bookService.getHomeBooksData.mockImplementation((request) =>
			of(respond(request)),
		);
		element.querySelector<HTMLElement>('[role="alert"] button')?.click();
		await settle();

		expect(element.querySelector('[role="alert"]')).toBeNull();
		expect(shelves().length).toBe(2);
	});

	it('says so when the catalogue is empty for the current filters', async () => {
		bookService.getHomeBooksData.mockReturnValue(
			of({
				shelves: { latestUpdated: [], recentlyAdded: [] },
				continueReading: [],
				readStates: [],
			}),
		);
		await render();

		expect(text('.message h2')).toBe('Nenhum livro por aqui');
	});
});
