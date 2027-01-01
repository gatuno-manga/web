import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookService } from '@features/books/services/book.service';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { QueueJobsService } from '@features/dashboard/services/queue-jobs.service';
import {
	DashboardOverview,
	DashboardProgress,
	JobQueue,
	QueueJob,
	ScraperJob,
	ScraperWork,
	WorkState,
} from '@models/dashboard.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { HomeComponent } from './home.component';

const overview: DashboardOverview = {
	counts: {
		books: 3,
		chapters: 10,
		users: 1,
		pages: 20,
		authors: 2,
		tags: 2,
		sensitiveContent: 2,
	},
	status: {
		books: [
			{ status: 'error', count: 1 },
			{ status: 'ready', count: 2 },
		],
		chapters: [],
	},
	tags: [{ name: 'Ação', count: 2 }],
	sensitiveContent: [
		{ name: 'Gore', count: 1 },
		{ name: 'Violência', count: 4 },
	],
};

const job = (id: string, state: WorkState): QueueJob => ({
	id,
	state,
	bookId: id,
	bookTitle: `Livro ${id}`,
	chapter: null,
});
const queue = (name: string, jobs: QueueJob[]): JobQueue => {
	const count = (state: WorkState) =>
		jobs.filter((item) => item.state === state).length;
	return {
		name,
		jobs,
		counts: {
			active: count('active'),
			waiting: count('waiting'),
			delayed: count('delayed'),
			completed: 0,
			failed: 0,
		},
	};
};

const scraperWith = (...ids: string[]): ScraperWork => ({
	jobs: ids.map(
		(id): ScraperJob => ({ ...job(id, 'active'), site: 'a.com', since: 0 }),
	),
	total: ids.length,
	lastPage: 1,
	sites: [],
});

describe('HomeComponent', () => {
	let fixture: ComponentFixture<HomeComponent>;
	let dashboard: MockedObject<DashboardService>;
	let books: MockedObject<BookService>;
	let queues: MockedObject<QueueJobsService>;

	const root = () => fixture.nativeElement as HTMLElement;
	const texts = (selector: string) =>
		Array.from(root().querySelectorAll(selector), (item) =>
			item.textContent?.trim(),
		);

	beforeEach(() => {
		dashboard = {
			getOverview: vi.fn().mockName('DashboardService.getOverview'),
			getProgressBooks: vi
				.fn()
				.mockName('DashboardService.getProgressBooks'),
			getTopTags: vi.fn().mockName('DashboardService.getTopTags'),
		} as unknown as MockedObject<DashboardService>;
		dashboard.getOverview.mockReturnValue(of(overview));
		dashboard.getProgressBooks.mockReturnValue(
			of({
				books: [{ id: 'b1', title: 'Livro b1' }],
			} as DashboardProgress),
		);
		books = {
			getBooksByIds: vi.fn().mockName('BookService.getBooksByIds'),
		} as unknown as MockedObject<BookService>;
		books.getBooksByIds.mockReturnValue(of([]));
		queues = {
			getQueues: vi.fn().mockName('QueueJobsService.getQueues'),
			getScraperWork: vi.fn().mockName('QueueJobsService.getScraperWork'),
		} as unknown as MockedObject<QueueJobsService>;
		queues.getQueues.mockReturnValue(of([]));
		queues.getScraperWork.mockReturnValue(of(scraperWith()));

		TestBed.configureTestingModule({
			imports: [HomeComponent, SharedTestingModule],
			providers: [
				{ provide: DashboardService, useValue: dashboard },
				{ provide: BookService, useValue: books },
				{ provide: QueueJobsService, useValue: queues },
			],
		});
	});

	const render = () => {
		fixture = TestBed.createComponent(HomeComponent);
		fixture.detectChanges();
	};

	it('lists the books being processed even when their covers fail', () => {
		books.getBooksByIds.mockReturnValue(
			throwError(() => new Error('offline')),
		);

		render();

		expect(texts('.book-title')).toEqual(['Livro b1']);
	});

	it('shows what is running before what waits in any queue', () => {
		queues.getQueues.mockReturnValue(
			of([
				queue('book-update-queue', [
					job('1', 'waiting'),
					job('2', 'waiting'),
					job('3', 'delayed'),
					job('4', 'waiting'),
				]),
				queue('chapter-scraping', [job('5', 'active')]),
			]),
		);

		render();

		expect(texts('app-work-row .title')).toEqual([
			'Livro 5',
			'Livro 1',
			'Livro 2',
			'Livro 3',
		]);
		expect(root().textContent).toContain('1 em execução e 4 esperando.');
	});

	it('shows the work of the scraper, which the queues of the API do not hold', () => {
		queues.getQueues.mockReturnValue(
			of([queue('book-update-queue', [job('1', 'delayed')])]),
		);
		queues.getScraperWork.mockReturnValue(of(scraperWith('c1', 'c2')));

		render();

		expect(texts('app-work-row .title')).toEqual([
			'Livro c1',
			'Livro c2',
			'Livro 1',
		]);
		expect(root().textContent).toContain('2 no scraper e 1 esperando.');
	});

	it('shows a few of the books in process and loads the covers of those only', () => {
		const ids = Array.from({ length: 8 }, (_, index) => `b${index}`);
		dashboard.getProgressBooks.mockReturnValue(
			of({
				books: ids.map((id) => ({ id, title: id })),
			} as DashboardProgress),
		);
		render();

		expect(texts('.book-title')).toEqual(ids.slice(0, 6));
		expect(books.getBooksByIds).toHaveBeenLastCalledWith(ids.slice(0, 6));
		books.getBooksByIds.mockClear();

		const more = root().querySelector<HTMLElement>('button.action');
		expect(more?.textContent).toContain('(2)');
		more?.click();
		fixture.detectChanges();

		expect(texts('.book-title')).toEqual(ids);
		expect(root().querySelector('button.action')).toBeNull();
	});

	describe('with sensitive categories', () => {
		const chip = (label: string) => {
			const button = Array.from(
				root().querySelectorAll<HTMLElement>('.chip'),
			).find((item) => item.textContent?.trim() === label);
			if (!button) throw new Error(`no chip "${label}"`);
			button.click();
			fixture.detectChanges();
		};
		const tagNames = () =>
			fixture.componentInstance
				.rankings()?.[0]
				.items.map(({ name }) => name);

		beforeEach(() => {
			dashboard.getOverview.mockReturnValue(
				of({
					...overview,
					sensitiveContent: [
						{ name: 'Gore', count: 1 },
						{ name: 'safe', count: 9 },
					],
				}),
			);
		});

		it('lists the books in no category among the others', () => {
			render();

			const [, sensitive] = fixture.componentInstance.rankings() ?? [];
			expect(
				sensitive.items.map(({ name, count }) => [name, count]),
			).toEqual([
				['Safe', 9],
				['Gore', 1],
			]);
			expect(texts('.chip')).toEqual(['Safe', 'Gore']);
		});

		it('counts the tags only in the chosen categories and goes back to all', () => {
			dashboard.getTopTags.mockReturnValue(
				of([{ name: 'Terror', count: 1 }]),
			);
			render();

			chip('Safe');
			chip('Gore');

			expect(dashboard.getTopTags).toHaveBeenLastCalledWith([
				'safe',
				'Gore',
			]);
			expect(tagNames()).toEqual(['Terror']);

			chip('Safe');
			chip('Gore');

			expect(tagNames()).toEqual(['Ação']);
		});

		it('ignores the answer to a filter that already changed', () => {
			const slow = new Subject<{ name: string; count: number }[]>();
			dashboard.getTopTags.mockReturnValueOnce(slow);
			render();

			chip('Gore');
			chip('Gore');
			slow.next([{ name: 'Terror', count: 1 }]);

			expect(tagNames()).toEqual(['Ação']);
		});

		it('does not show the tags of every book as if they were filtered', () => {
			dashboard.getTopTags.mockReturnValue(
				throwError(() => new Error('offline')),
			);
			render();

			chip('Gore');

			expect(tagNames()).toEqual([]);
			expect(root().textContent).toContain(
				'Não foi possível filtrar as tags.',
			);
		});
	});

	it('measures each bar against the biggest count of its list', () => {
		render();

		const [, sensitive] = fixture.componentInstance.rankings() ?? [];
		expect(sensitive.items.map(({ name, share }) => [name, share])).toEqual(
			[
				['Violência', 1],
				['Gore', 0.25],
			],
		);
	});

	it('says that a part failed, shows the rest and tries again', () => {
		dashboard.getOverview.mockReturnValue(
			throwError(() => new Error('offline')),
		);
		render();
		expect(texts('.book-title')).toEqual(['Livro b1']);

		dashboard.getOverview.mockReturnValue(of(overview));
		root().querySelector<HTMLElement>('app-load-error button')?.click();
		fixture.detectChanges();

		expect(root().querySelector('app-load-error')).toBeNull();
		expect(texts('app-number-card .value')[0]).toBe('3');
	});
});
