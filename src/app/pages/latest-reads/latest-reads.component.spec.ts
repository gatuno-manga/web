import { PLATFORM_ID, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { BookService } from '@features/books/services/book.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from '@features/reading/services/reading-progress.service';
import { BookBasic, Chapter } from '@models/book.models';
import { settle } from '@testing/settle';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { LatestReadsComponent } from './latest-reads.component';

const read = (
	bookId: string,
	chapterId: string,
	minutesAgo: number,
): ReadingProgress => ({
	id: `guest_${chapterId}`,
	chapterId,
	bookId,
	userId: 'guest',
	pageIndex: 0,
	updatedAt: new Date(Date.now() - minutesAgo * 60000),
});

const chapter = (id: string, data: Partial<Chapter> = {}) =>
	({ id, index: 5, title: 'Cinzas', ...data }) as Chapter;

describe('LatestReadsComponent', () => {
	let fixture: ComponentFixture<LatestReadsComponent>;
	let element: HTMLElement;
	let bookService: MockedObject<BookService>;
	let chapterService: MockedObject<ChapterService>;
	let progressService: MockedObject<ReadingProgressService>;
	const userIdSignal = signal<string | null>(null);

	const books = (data: Record<string, Partial<BookBasic>> = {}) =>
		bookService.getBooksByIds.mockImplementation((ids) =>
			of(
				ids.map(
					(id) =>
						({
							id,
							title: `Livro ${id}`,
							cover: `http://covers.test/${id}.jpg`,
							sensitiveContent: [],
							...data[id],
						}) as BookBasic,
				),
			),
		);
	const render = async () => {
		TestBed.inject(SensitiveContentService).allowContentSignal.set([]);
		fixture = TestBed.createComponent(LatestReadsComponent);
		element = fixture.nativeElement;
		fixture.detectChanges();
		await settle(fixture);
	};
	const all = (selector: string) => [
		...element.querySelectorAll<HTMLElement>(selector),
	];
	const texts = (selector: string) =>
		all(selector).map((node) => node.textContent?.trim());
	const hrefs = (selector: string) =>
		all(selector).map((node) => node.getAttribute('href'));
	const toggle = () => all('app-icon-button button')[0];
	const messageButton = () => all('.message button')[0];

	beforeEach(() => {
		userIdSignal.set(null);
		bookService = {
			getBooksByIds: vi.fn().mockName('BookService.getBooksByIds'),
		} as unknown as MockedObject<BookService>;
		books();
		chapterService = {
			getChaptersBatch: vi
				.fn()
				.mockName('ChapterService.getChaptersBatch'),
		} as unknown as MockedObject<ChapterService>;
		chapterService.getChaptersBatch.mockImplementation((ids) =>
			of(ids.map((id) => chapter(id))),
		);
		progressService = {
			getAllProgress: vi
				.fn()
				.mockName('ReadingProgressService.getAllProgress'),
		} as unknown as MockedObject<ReadingProgressService>;
		progressService.getAllProgress.mockResolvedValue([]);

		TestBed.configureTestingModule({
			imports: [LatestReadsComponent, SharedTestingModule],
			providers: [
				{ provide: BookService, useValue: bookService },
				{ provide: ChapterService, useValue: chapterService },
				{ provide: ReadingProgressService, useValue: progressService },
				{ provide: UserTokenService, useValue: { userIdSignal } },
			],
		});
	});

	it('links chapters and "Retomar" to the route of the reader', async () => {
		progressService.getAllProgress.mockResolvedValue([
			read('b1', 'c1', 2),
			read('b1', 'c2', 1),
		]);
		await render();

		expect(hrefs('.chapter-link')).toEqual([
			'/books/b1/c2',
			'/books/b1/c1',
		]);
		expect(hrefs('.resume')).toEqual(['/books/b1/c2']);
	});

	it('gives the keyboard one link to the book, not two', async () => {
		progressService.getAllProgress.mockResolvedValue([read('b1', 'c1', 1)]);
		await render();

		const links = all('a[href="/books/b1"]');
		expect(links.length).toBe(2);
		expect(links.filter((link) => link.tabIndex === 0)).toEqual(
			all('.title-link'),
		);
	});

	it('shows the chapter number as the API sends it', async () => {
		progressService.getAllProgress.mockResolvedValue([
			read('b1', 'c1', 1),
			read('b1', 'c2', 2),
		]);
		// The API serializes the decimal column as text.
		const index = (value: string) => value as unknown as number;
		chapterService.getChaptersBatch.mockReturnValue(
			of([
				chapter('c1', { index: index('118.00000') }),
				chapter('c2', { index: index('9.50000'), title: '' }),
			]),
		);
		await render();

		expect(texts('.chapter-link')).toEqual([
			'Cap. 118: Cinzas',
			'Capítulo 9,5',
		]);
	});

	it('puts the latest reading first and highlights only it', async () => {
		progressService.getAllProgress.mockResolvedValue([
			read('b1', 'c1', 3 * 24 * 60),
			read('b2', 'c2', 0),
		]);
		await render();

		expect(texts('.title-link')).toEqual(['Livro b2', 'Livro b1']);
		expect(texts('.day')[0]).toBe('Hoje');
		expect(
			all('.resume').map((link) =>
				link.classList.contains('action--primary'),
			),
		).toEqual([true, false]);
	});

	it('downloads right away only the covers of the first screen', async () => {
		progressService.getAllProgress.mockResolvedValue(
			[1, 2, 3, 4].map((n) => read(`b${n}`, `c${n}`, 0)),
		);
		await render();

		expect(
			all('.cover-image').map((image) => image.getAttribute('loading')),
		).toEqual(['eager', 'eager', 'eager', 'lazy']);
	});

	it('keeps every trace of sensitive books out until asked', async () => {
		books({
			b1: {
				title: 'Rosa de Sangue',
				sensitiveContent: [{ id: 's1', name: 'Gore' }],
			},
		});
		progressService.getAllProgress.mockResolvedValue([
			read('b1', 'c1', 1),
			read('b2', 'c2', 2),
		]);
		await render();

		expect(texts('.title-link')).toEqual(['Livro b2']);
		expect(element.innerHTML).not.toContain('Rosa');
		expect(element.innerHTML).not.toContain('b1.jpg');
		expect(toggle().getAttribute('aria-pressed')).toBe('false');

		toggle().click();
		fixture.detectChanges();

		expect(texts('.title-link')).toEqual(['Rosa de Sangue', 'Livro b2']);
		expect(toggle().getAttribute('aria-pressed')).toBe('true');
	});

	it('shows a sensitive book only when all of its content is allowed', async () => {
		books({
			b1: {
				sensitiveContent: [
					{ id: 's1', name: 'Gore' },
					{ id: 's2', name: 'Nudity' },
				],
			},
		});
		progressService.getAllProgress.mockResolvedValue([
			read('b1', 'c1', 0),
			read('b2', 'c2', 0),
		]);
		await render();
		const { allowContentSignal } = TestBed.inject(SensitiveContentService);

		allowContentSignal.set(['Gore']);
		fixture.detectChanges();
		expect(texts('.title-link')).toEqual(['Livro b2']);

		allowContentSignal.set(['Gore', 'Nudity']);
		fixture.detectChanges();
		expect(texts('.title-link')).toEqual(['Livro b1', 'Livro b2']);
	});

	it('explains that everything is hidden and offers to show it', async () => {
		books({ b1: { sensitiveContent: [{ id: 's1', name: 'Gore' }] } });
		progressService.getAllProgress.mockResolvedValue([read('b1', 'c1', 0)]);
		await render();

		expect(texts('.message h2')).toEqual([
			'Suas leituras recentes estão ocultas.',
		]);

		messageButton().click();
		fixture.detectChanges();

		expect(texts('.title-link')).toEqual(['Livro b1']);
		expect(toggle().getAttribute('aria-pressed')).toBe('true');
	});

	it('tells an empty history apart from one still being read', async () => {
		let finish: (progress: ReadingProgress[]) => void = () => {};
		progressService.getAllProgress.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		fixture = TestBed.createComponent(LatestReadsComponent);
		element = fixture.nativeElement;
		fixture.detectChanges();

		expect(all('.skeleton').length).toBe(5);
		expect(all('.message').length).toBe(0);

		finish([]);
		await settle(fixture);

		expect(all('.skeleton').length).toBe(0);
		expect(texts('.message h2')).toEqual([
			'Seu histórico de leitura está vazio.',
		]);
		expect(hrefs('.message a')).toEqual(['/books']);
		expect(bookService.getBooksByIds).not.toHaveBeenCalled();
	});

	it('renders the loading state on the server, which has no history', async () => {
		TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
		await render();

		expect(all('.skeleton').length).toBe(5);
		expect(all('.message').length).toBe(0);
	});

	for (const request of ['books', 'chapters']) {
		it(`shows an error with a retry when the ${request} fail`, async () => {
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			progressService.getAllProgress.mockResolvedValue([
				read('b1', 'c1', 0),
			]);
			const spy =
				request === 'books'
					? bookService.getBooksByIds
					: chapterService.getChaptersBatch;
			spy.mockReturnValue(throwError(() => new Error('offline')));
			await render();

			expect(all('[role="alert"]').length).toBe(1);

			books();
			chapterService.getChaptersBatch.mockReturnValue(
				of([chapter('c1')]),
			);
			messageButton().click();
			await settle(fixture);

			expect(all('[role="alert"]').length).toBe(0);
			expect(texts('.title-link')).toEqual(['Livro b1']);
		});
	}

	it('follows the session: other history, sensitive content hidden again', async () => {
		books({ b1: { sensitiveContent: [{ id: 's1', name: 'Gore' }] } });
		progressService.getAllProgress.mockImplementation(async (userId) =>
			userId === 'u1' ? [read('b1', 'c1', 0)] : [read('b2', 'c2', 0)],
		);
		userIdSignal.set('u1');
		await render();
		toggle().click();
		fixture.detectChanges();
		expect(texts('.title-link')).toEqual(['Livro b1']);

		userIdSignal.set(null);
		fixture.detectChanges();
		expect(all('.title-link').length).toBe(0);
		await settle(fixture);

		expect(texts('.title-link')).toEqual(['Livro b2']);
		expect(toggle().getAttribute('aria-pressed')).toBe('false');
	});

	it('drops the answer of the previous session when it arrives late', async () => {
		let finishFirst: (progress: ReadingProgress[]) => void = () => {};
		progressService.getAllProgress.mockImplementation((userId) =>
			userId === 'u1'
				? new Promise((resolve) => {
						finishFirst = resolve;
					})
				: Promise.resolve([read('b2', 'c2', 0)]),
		);
		userIdSignal.set('u1');
		fixture = TestBed.createComponent(LatestReadsComponent);
		element = fixture.nativeElement;
		fixture.detectChanges();

		userIdSignal.set(null);
		fixture.detectChanges();
		await settle(fixture);
		finishFirst([read('b1', 'c1', 0)]);
		await settle(fixture);

		expect(texts('.title-link')).toEqual(['Livro b2']);
	});
});
