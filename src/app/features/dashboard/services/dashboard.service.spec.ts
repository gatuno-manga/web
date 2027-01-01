import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DashboardOverview, DashboardProgress } from '@models/dashboard.models';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
	let service: DashboardService;
	let httpMock: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [DashboardService],
		});
		service = TestBed.inject(DashboardService);
		httpMock = TestBed.inject(HttpTestingController);
	});

	afterEach(() => {
		httpMock.verify();
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	it('getOverview should call dashboard/overview and set headers', () => {
		const mockOverview: DashboardOverview = { totalBooks: 10 } as any;

		service.getOverview().subscribe((overview) => {
			expect(overview).toEqual(mockOverview);
		});

		const req = httpMock.expectOne('dashboard/overview');
		expect(req.request.method).toBe('GET');
		expect(req.request.headers.get('Cache-Control')).toBe(
			'no-cache, no-store, must-revalidate',
		);
		req.flush(mockOverview);
	});

	it('getProgressBooks should call books/dashboard/process-book', () => {
		const mockProgress: DashboardProgress = [] as any;

		service.getProgressBooks().subscribe((progress) => {
			expect(progress).toEqual(mockProgress);
		});

		const req = httpMock.expectOne('books/dashboard/process-book');
		expect(req.request.method).toBe('GET');
		req.flush(mockProgress);
	});

	it('getQueueStats reads the list that the API sends and the object that it documents', () => {
		const queues = [{ name: 'book-update-queue' }];

		for (const response of [queues, { queues }]) {
			let stats: unknown;
			service.getQueueStats().subscribe((value) => {
				stats = value;
			});
			httpMock.expectOne('books/dashboard/queue-stats').flush(response);
			expect(stats).toEqual(queues);
		}
	});

	it('getTopTags sends each category, so the API can tell them apart', () => {
		service.getTopTags(['safe', 'Gore, leve']).subscribe();

		const { request } = httpMock.expectOne(
			({ url }) => url === 'dashboard/tags',
		);
		expect(request.params.getAll('sensitiveContent')).toEqual([
			'safe',
			'Gore, leve',
		]);
	});

	it('getProcessingChapters asks for one page of one site', () => {
		service
			.getProcessingChapters({ page: 2, limit: 10, site: 'a.com' })
			.subscribe();

		httpMock.expectOne(
			'books/dashboard/processing-chapters?page=2&limit=10&site=a.com',
		);
	});

	it('forceUpdateAll should call books/check-all-updates', () => {
		service.forceUpdateAll().subscribe();

		const req = httpMock.expectOne('books/check-all-updates');
		expect(req.request.method).toBe('POST');
		expect(req.request.body).toEqual({});
		req.flush({});
	});
});
