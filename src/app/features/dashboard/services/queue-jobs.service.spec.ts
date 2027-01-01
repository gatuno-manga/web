import { TestBed } from '@angular/core/testing';
import { BookService } from '@features/books/services/book.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { Chapter } from '@models/book.models';
import { JobQueue, QueueInfo, ScraperWork } from '@models/dashboard.models';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { DashboardService } from './dashboard.service';
import { QueueJobsService } from './queue-jobs.service';

const bookQueue: QueueInfo = {
	name: 'book-update-queue',
	counts: { active: 1, waiting: 1, delayed: 1, completed: 0, failed: 0 },
	activeJobs: [{ id: 'book-update-b1', bookId: 'b1', chapterId: null }],
	pendingJobs: [
		{ id: 'book-update-b2', bookId: 'b2', chapterId: null },
		{ id: 'book-update-b3', bookId: 'b3', chapterId: null },
	],
};
const chapterQueue: QueueInfo = {
	name: 'chapter-scraping',
	counts: { active: 1, waiting: 0, delayed: 0, completed: 0, failed: 0 },
	activeJobs: [{ id: 'chapter-scraping-c1', bookId: null, chapterId: null }],
	pendingJobs: [],
};

describe('QueueJobsService', () => {
	let service: QueueJobsService;
	let books: MockedObject<BookService>;
	let chapters: MockedObject<ChapterService>;

	const load = () => {
		let queues: JobQueue[] = [];
		service.getQueues().subscribe((value) => {
			queues = value;
		});
		return queues;
	};

	beforeEach(() => {
		books = {
			getBooksByIds: vi.fn().mockName('BookService.getBooksByIds'),
		} as unknown as MockedObject<BookService>;
		books.getBooksByIds.mockImplementation((ids) =>
			of(ids.map((id) => ({ id, title: `Livro ${id}` }) as never)),
		);
		chapters = {
			getChaptersBatch: vi
				.fn()
				.mockName('ChapterService.getChaptersBatch'),
		} as unknown as MockedObject<ChapterService>;
		chapters.getChaptersBatch.mockReturnValue(
			of([
				{
					id: 'c1',
					bookId: 'b1',
					bookTitle: 'Livro b1',
					index: 27,
					title: 'Capítulo 27: Aço frio',
				} as Chapter,
			]),
		);
		TestBed.configureTestingModule({
			providers: [
				{ provide: BookService, useValue: books },
				{ provide: ChapterService, useValue: chapters },
				{
					provide: DashboardService,
					useValue: {
						getQueueStats: () => of([bookQueue, chapterQueue]),
						getProcessingChapters: () =>
							of({
								data: [
									{
										id: 'c1',
										title: 'Capítulo 27: Aço frio',
										index: 27,
										bookId: 'b1',
										bookTitle: 'Livro b1',
										site: 'a.com',
										updatedAt: '2026-01-01T00:00:00.000Z',
									},
								],
								metadata: { total: 31, page: 1, lastPage: 4 },
								sites: [{ site: 'a.com', count: 31 }],
							}),
					},
				},
			],
		});
		service = TestBed.inject(QueueJobsService);
	});

	it('names a scraping job, which only has the chapter in its own id', () => {
		expect(load()[1].jobs).toEqual([
			{
				id: 'chapter-scraping-c1',
				state: 'active',
				bookId: 'b1',
				bookTitle: 'Livro b1',
				chapter: { index: 27, title: 'Aço frio' },
			},
		]);
		expect(chapters.getChaptersBatch).toHaveBeenCalledTimes(1);
		expect(chapters.getChaptersBatch).toHaveBeenCalledWith(['c1']);
	});

	it('tells the scheduled jobs from the ones in the queue', () => {
		expect(load()[0].jobs.map(({ state }) => state)).toEqual([
			'active',
			'waiting',
			'delayed',
		]);
	});

	it('does not ask for the same names each time the queues refresh', () => {
		load();
		load();

		expect(books.getBooksByIds).toHaveBeenCalledTimes(1);
		expect(chapters.getChaptersBatch).toHaveBeenCalledTimes(1);
	});

	it('shows the chapters in the scraper as running jobs, without asking for their names', () => {
		let work: ScraperWork | undefined;
		service.getScraperWork({ page: 1, limit: 10 }).subscribe((value) => {
			work = value;
		});

		expect(work).toEqual({
			jobs: [
				{
					id: 'c1',
					state: 'active',
					bookId: 'b1',
					bookTitle: 'Livro b1',
					chapter: { index: 27, title: 'Aço frio' },
					site: 'a.com',
					since: Date.UTC(2026, 0, 1),
				},
			],
			total: 31,
			lastPage: 4,
			sites: [{ site: 'a.com', count: 31 }],
		});
		expect(chapters.getChaptersBatch).not.toHaveBeenCalled();
	});

	it('lists the jobs even when their names fail to load', () => {
		books.getBooksByIds.mockReturnValue(
			throwError(() => new Error('offline')),
		);

		const [{ jobs }] = load();

		expect(
			jobs.map(({ bookId, bookTitle }) => [bookId, bookTitle]),
		).toEqual([
			['b1', null],
			['b2', null],
			['b3', null],
		]);
	});
});
