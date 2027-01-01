import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import {
	BookBasic,
	BookList,
	BookPageOptions,
	HomeBooksData,
	HomeBooksRequest,
} from '@models/book.models';
import { OfflineBook } from '@models/offline.models';
import { firstValueFrom } from 'rxjs';
import type { MockedObject } from 'vitest';
import { BookService, ThrottledError } from './book.service';
import { DownloadService } from './download.service';
import { SensitiveContentService } from './sensitive-content.service';
import { TagsService } from './tags.service';

describe('BookService', () => {
	let service: BookService;
	let downloadServiceSpy: MockedObject<DownloadService>;
	let sensitiveContentServiceSpy: MockedObject<SensitiveContentService>;
	let _userTokenServiceSpy: MockedObject<UserTokenService>;
	let _websocketServiceSpy: MockedObject<MqttService>;

	const mockBlob = new Blob([''], { type: 'image/jpeg' });

	const mockOfflineBooks: OfflineBook[] = [
		{
			id: '1',
			title: 'Safe Book',
			cover: mockBlob,
			description: 'A safe book',
			publication: 2023,
			authors: [{ id: 'a1', name: 'Author 1' }],
			tags: [{ id: 't1', name: 'Adventure' }],
			sensitiveContent: [],
			totalChapters: 10,
			updatedAt: new Date(),
		},
		{
			id: '2',
			title: 'Sensitive Book Gore',
			cover: mockBlob,
			description: 'Contains gore',
			publication: 2023,
			authors: [{ id: 'a2', name: 'Author 2' }],
			tags: [{ id: 't2', name: 'Horror' }],
			sensitiveContent: [{ id: 'sc1', name: 'Gore' }],
			totalChapters: 5,
			updatedAt: new Date(),
		},
		{
			id: '3',
			title: 'Sensitive Book Nudity',
			cover: mockBlob,
			description: 'Contains nudity',
			publication: 2023,
			authors: [{ id: 'a3', name: 'Author 3' }],
			tags: [{ id: 't3', name: 'Romance' }],
			sensitiveContent: [{ id: 'sc2', name: 'Nudity' }],
			totalChapters: 8,
			updatedAt: new Date(),
		},
		{
			id: '4',
			title: 'Mixed Sensitive Book',
			cover: mockBlob,
			description: 'Gore and Nudity',
			publication: 2023,
			authors: [],
			tags: [],
			sensitiveContent: [
				{ id: 'sc1', name: 'Gore' },
				{ id: 'sc2', name: 'Nudity' },
			],
			totalChapters: 12,
			updatedAt: new Date(),
		},
		{
			id: '5',
			title: 'Undefined Tags Book',
			cover: mockBlob,
			description: 'No tags info',
			publication: 2024,
			authors: [],
			tags: undefined as any, // Simulate missing data
			sensitiveContent: [],
			totalChapters: 2,
			updatedAt: new Date(),
		},
	];

	beforeEach(() => {
		const downloadSpy = {
			getAllBooks: vi.fn().mockName('DownloadService.getAllBooks'),
		};
		const sensitiveSpy = {
			getContentAllow: vi
				.fn()
				.mockName('SensitiveContentService.getContentAllow'),
			allowContentSignal: signal([]),
		};
		const userTokenSpy = {
			hasValidAccessToken: false,
			hasValidRefreshToken: false,
		};
		const websocketSpy = {
			connect: vi.fn().mockName('MqttService.connect'),
			disconnect: vi.fn().mockName('MqttService.disconnect'),
		};

		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				BookService,
				{ provide: DownloadService, useValue: downloadSpy },
				{ provide: SensitiveContentService, useValue: sensitiveSpy },
				{ provide: UserTokenService, useValue: userTokenSpy },
				{ provide: MqttService, useValue: websocketSpy },
			],
		});

		service = TestBed.inject(BookService);
		downloadServiceSpy = TestBed.inject(
			DownloadService,
		) as MockedObject<DownloadService>;
		sensitiveContentServiceSpy = TestBed.inject(
			SensitiveContentService,
		) as MockedObject<SensitiveContentService>;
		_userTokenServiceSpy = TestBed.inject(
			UserTokenService,
		) as MockedObject<UserTokenService>;
		_websocketServiceSpy = TestBed.inject(
			MqttService,
		) as MockedObject<MqttService>;

		// Default mock behavior
		downloadServiceSpy.getAllBooks.mockResolvedValue(mockOfflineBooks);
		sensitiveContentServiceSpy.getContentAllow.mockReturnValue([]); // Default: allow nothing

		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:url');
	});

	describe('randomBook', () => {
		const excludedTagsOf = (options?: BookPageOptions) => {
			TestBed.inject(TagsService).excludedTagsSignal.set(['horror']);
			service.randomBook(options).subscribe();
			return TestBed.inject(HttpTestingController)
				.expectOne((request) => request.url === 'books/random')
				.request.params.getAll('excludeTags');
		};

		it('never draws a tag that the reader chose not to see', () => {
			expect(excludedTagsOf()).toEqual(['horror']);
		});

		it('keeps the exclusions of the filters in use', () => {
			expect(excludedTagsOf({ excludeTags: ['horror', 'gore'] })).toEqual(
				['horror', 'gore'],
			);
		});
	});

	describe('getBooksByIds', () => {
		const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
		const request = (wanted: string[]) => {
			let result: BookBasic[] | undefined;
			const failed = vi.fn().mockName('error');
			service.getBooksByIds(wanted).subscribe({
				next: (books) => (result = books),
				error: failed,
			});
			const http = TestBed.inject(HttpTestingController).expectOne(
				(req) => req.url === 'books',
			);
			return { http, failed, result: () => result };
		};

		it('asks for all the books at once, without hiding any', () => {
			const { params } = request(ids).http.request;

			expect(params.getAll('ids')).toEqual(ids);
			expect(params.get('limit')).toBe('6');
			expect(params.has('sensitiveContent')).toBe(false);
			expect(params.has('excludeTags')).toBe(false);
		});

		it('respects the smallest page the API accepts', () => {
			expect(request(['a']).http.request.params.get('limit')).toBe('5');
		});

		it('keeps the sensitive content and reads the colours of the cover', () => {
			const { http, result } = request(['a']);
			const sensitiveContent = [{ id: 's1', name: 'Gore' }];
			http.flush({
				data: [
					{
						id: 'a',
						sensitiveContent,
						coverMetadata: { blurHash: 'h', dominantColor: '#fff' },
					},
				],
			});

			expect(result()?.[0]).toEqual(
				expect.objectContaining({
					sensitiveContent,
					blurHash: 'h',
					dominantColor: '#fff',
				}),
			);
		});

		it('reports the failure instead of returning no books', () => {
			const { http, failed, result } = request(['a']);
			http.flush(null, { status: 500, statusText: 'Error' });

			expect(failed).toHaveBeenCalled();
			expect(result()).toBeUndefined();
		});
	});

	describe('getHomeBooksData', () => {
		const node = (id: string, data = {}) => ({
			id,
			title: id,
			description: null,
			totalChapters: 1,
			updatedAt: '2026-01-01T00:00:00Z',
			covers: [],
			...data,
		});
		const request = (options: Partial<HomeBooksRequest>) => {
			let result: HomeBooksData | undefined;
			const failed = vi.fn().mockName('error');
			service
				.getHomeBooksData({
					includeShelves: true,
					continueReadingIds: [],
					...options,
				})
				.subscribe({ next: (data) => (result = data), error: failed });
			const controller = TestBed.inject(HttpTestingController);
			const http = controller.expectOne((req) =>
				req.body.query.includes('GetHomeBooks'),
			);
			const [readStates] = controller.match((req) =>
				req.body.query.includes('GetReadStates'),
			);
			return { http, readStates, failed, result: () => result };
		};

		it('returns the books being read in the order they were asked for', () => {
			const { http, result } = request({
				includeShelves: false,
				continueReadingIds: ['a', 'b', 'removed'],
			});
			http.flush({
				data: { continueReading: { data: [node('b'), node('a')] } },
			});

			expect(result()?.continueReading.map((b) => b.id)).toEqual([
				'a',
				'b',
			]);
			expect(result()?.shelves).toBeNull();
		});

		it('stays out of the hydration cache, since the home transfers the shelves itself', () => {
			const { http } = request({});

			expect(http.request.transferCache).toBe(false);
		});

		it('uses the thumbnail of the main cover of each book', () => {
			const { http, result } = request({});
			const covers = [
				{ thumbnailUrl: 'other_w300.webp', isMain: false },
				{
					thumbnailUrl: 'main_w300.webp',
					isMain: true,
					metadata: { blurHash: 'hash', dominantColor: '#123456' },
				},
			];
			http.flush({
				data: {
					latestUpdated: { data: [node('a', { covers })] },
					recentlyAdded: { data: [node('b')] },
				},
			});

			expect(result()?.shelves?.latestUpdated[0]).toEqual(
				expect.objectContaining({
					cover: 'main_w300.webp',
					blurHash: 'hash',
					dominantColor: '#123456',
				}),
			);
			expect(result()?.shelves?.recentlyAdded[0].cover).toBeNull();
		});

		it('does not trust a list of read chapters that may be cut short', () => {
			const { http, readStates, result } = request({ readStatesOf: 'a' });
			const chapter = { languageCode: 'pt-BR', read: true };
			http.flush({ data: {} });
			readStates.flush({
				data: {
					book: { chapters: { data: Array(2000).fill(chapter) } },
				},
			});

			expect(result()?.readStates).toEqual([]);
		});

		it('returns the read chapters of the book being read', () => {
			const { http, readStates, result } = request({ readStatesOf: 'a' });
			const chapter = { languageCode: 'pt-BR', read: true };
			http.flush({ data: {} });
			readStates.flush({
				data: { book: { chapters: { data: [chapter] } } },
			});

			expect(result()?.readStates).toEqual([chapter]);
		});

		it('shows the books when the API does not know the read chapters', () => {
			const { http, readStates, result } = request({ readStatesOf: 'a' });
			http.flush({ data: { latestUpdated: { data: [node('a')] } } });
			readStates.flush(
				{ errors: [{ message: 'Cannot query field "read"' }] },
				{ status: 400, statusText: 'Bad Request' },
			);

			expect(result()?.shelves?.latestUpdated.length).toBe(1);
			expect(result()?.readStates).toEqual([]);
		});

		it('does not ask for read chapters without a book', () => {
			expect(request({}).readStates).toBeUndefined();
		});

		it('fails when the API answers without data, instead of looking empty', () => {
			const { http, failed } = request({});
			http.flush({ data: null, errors: [{ message: 'erro' }] });

			expect(failed).toHaveBeenCalled();
		});
	});

	describe('getOfflineBooks', () => {
		it('should return all safe books when no sensitive content is allowed', async () => {
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([]);

			const page = await firstValueFrom(service.getOfflineBooks({}));

			expect(page.data.length).toBe(2); // Safe Book + Undefined Tags Book
			expect(page.data.find((b) => b.id === '1')).toBeTruthy();
			expect(page.data.find((b) => b.id === '5')).toBeTruthy();
			expect(page.data.find((b) => b.id === '2')).toBeUndefined(); // Gore
		});

		it('should return safe books + allowed sensitive content (by Name)', async () => {
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([
				'Gore',
			]);

			const page = await firstValueFrom(service.getOfflineBooks({}));

			expect(page.data.length).toBe(3); // Safe(1) + Gore(2) + Undefined(5)
			expect(page.data.find((b) => b.id === '2')).toBeTruthy(); // Gore allowed
			expect(page.data.find((b) => b.id === '3')).toBeUndefined(); // Nudity not allowed
			expect(page.data.find((b) => b.id === '4')).toBeUndefined(); // Mixed (Gore ok, Nudity block)
		});

		it('should return safe books + allowed sensitive content (by ID)', async () => {
			// Simulating preference stored as IDs
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue(['sc2']); // Nudity ID

			const page = await firstValueFrom(service.getOfflineBooks({}));

			expect(page.data.length).toBe(3); // Safe(1) + Nudity(3) + Undefined(5)
			expect(page.data.find((b) => b.id === '3')).toBeTruthy();
			expect(page.data.find((b) => b.id === '2')).toBeUndefined();
		});

		it('should handle books with multiple sensitive contents correctly', async () => {
			// Need both 'Gore' and 'Nudity' to see book 4
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([
				'Gore',
				'Nudity',
			]);

			const page = await firstValueFrom(service.getOfflineBooks({}));

			expect(page.data.length).toBe(5); // All books visible
			expect(page.data.find((b) => b.id === '4')).toBeTruthy();
		});

		it('should filter by search term (case insensitive)', async () => {
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([
				'Gore',
				'Nudity',
			]);

			const page = await firstValueFrom(
				service.getOfflineBooks({ search: 'safe' }),
			);

			expect(page.data.length).toBe(1);
			expect(page.data[0].id).toBe('1');
		});

		it('should filter by tags', async () => {
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([]);

			const page = await firstValueFrom(
				service.getOfflineBooks({ tags: ['Adventure'] }),
			);

			expect(page.data.length).toBe(1);
			expect(page.data[0].id).toBe('1');
		});

		it('should handle undefined tags safely', async () => {
			sensitiveContentServiceSpy.getContentAllow.mockReturnValue([]);

			// Searching for a tag that doesn't exist, should safely check book 5 (undefined tags) without crashing
			const page = await firstValueFrom(
				service.getOfflineBooks({ tags: ['NonExistent'] }),
			);

			expect(page.data.length).toBe(0);
		});

		it('should keep the covers on screen valid after their book is deleted and another list is loaded', async () => {
			const cover = new Blob(['capa'], { type: 'image/webp' });
			downloadServiceSpy.getAllBooks.mockResolvedValue([
				{ ...mockOfflineBooks[0], cover },
			]);
			const { data } = await firstValueFrom(service.getOfflineBooks({}));

			downloadServiceSpy.getAllBooks.mockResolvedValue([]);
			await firstValueFrom(service.getOfflineBooks({ search: 'x' }));

			expect(data[0].cover).toBe(
				`data:image/webp;base64,${btoa('capa')}`,
			);
		});

		it('should create no object URL, which nobody could tell when to revoke', async () => {
			await firstValueFrom(service.getOfflineBooks({}));

			expect(URL.createObjectURL).not.toHaveBeenCalled();
		});
	});

	it('getBooksGraphQL lists the thumbnail of the main cover', () => {
		let cover: string | undefined;
		service
			.getBooksGraphQL({ page: 1 }, ['id', 'cover'])
			.subscribe(({ data }) => (cover = data[0].cover));

		const http = TestBed.inject(HttpTestingController).expectOne('graphql');
		http.flush({
			data: {
				books: {
					data: [
						{
							id: 'a',
							covers: [
								{
									thumbnailUrl: 'other_w300.webp',
									isMain: false,
								},
								{
									thumbnailUrl: 'main_w300.webp',
									isMain: true,
								},
							],
						},
					],
				},
			},
		});

		expect(http.request.body.query).toContain('covers { thumbnailUrl ');
		expect(cover).toBe('main_w300.webp');
	});

	it('getBooksGraphQL hands over the other sizes of the main cover, for the layouts that show it small', () => {
		let book: BookList | undefined;
		service
			.getBooksGraphQL({ page: 1 }, ['id', 'cover'])
			.subscribe(({ data }) => (book = data[0]));

		const variants = [{ width: 75, url: 'main_w75.webp' }];
		const http = TestBed.inject(HttpTestingController).expectOne('graphql');
		http.flush({
			data: {
				books: {
					data: [
						{
							id: 'a',
							covers: [
								{
									thumbnailUrl: 'other_w300.webp',
									isMain: false,
									variants: [
										{ width: 75, url: 'other_w75.webp' },
									],
								},
								{
									thumbnailUrl: 'main_w300.webp',
									isMain: true,
									variants,
								},
							],
						},
					],
				},
			},
		});

		expect(http.request.body.query).toContain('variants { width url }');
		expect(book?.coverVariants).toEqual(variants);
	});

	it('getBooksGraphQL reports the failure instead of an empty or offline list', () => {
		const error = vi.fn().mockName('error');
		service.getBooksGraphQL({ page: 1 }).subscribe({ error });

		TestBed.inject(HttpTestingController)
			.expectOne('graphql')
			.flush(null, { status: 500, statusText: 'Server Error' });

		expect(error).toHaveBeenCalledTimes(1);
	});

	describe('when the API throttles the list of books', () => {
		const refusal = {
			errors: [{ message: 'ThrottlerException: Too Many Requests' }],
			data: null,
		};
		const nextRequest = () =>
			TestBed.inject(HttpTestingController).expectOne('graphql');

		beforeEach(() => vi.useFakeTimers());
		afterEach(() => vi.useRealTimers());

		it('waits and asks again, instead of failing for who changes page fast', () => {
			const next = vi.fn().mockName('next');
			const error = vi.fn().mockName('error');
			service.getBooksGraphQL({ page: 2 }).subscribe({ next, error });

			nextRequest().flush(refusal);
			TestBed.inject(HttpTestingController).expectNone('graphql');
			vi.advanceTimersByTime(1000);
			const retry = nextRequest();
			retry.flush({ data: { books: { data: [], page: 2 } } });

			expect(retry.request.transferCache).toBe(false);
			expect(next).toHaveBeenCalledWith({ data: [], page: 2 });
			expect(error).not.toHaveBeenCalled();
		});

		it('gives up after a few tries and tells the reason', () => {
			const error = vi.fn().mockName('error');
			service.getBooksGraphQL({ page: 1 }).subscribe({ error });

			for (const delay of [1000, 2000, 4000]) {
				nextRequest().flush(refusal);
				vi.advanceTimersByTime(delay);
			}
			nextRequest().flush(refusal);

			expect(error).toHaveBeenCalledWith(expect.any(ThrottledError));
		});

		it('stops asking when nobody waits for the answer', () => {
			const request = service.getBooksGraphQL({ page: 1 }).subscribe();
			nextRequest().flush(refusal);

			request.unsubscribe();
			vi.advanceTimersByTime(10_000);

			TestBed.inject(HttpTestingController).expectNone('graphql');
		});

		it('does not repeat a request that failed for another reason', () => {
			const error = vi.fn().mockName('error');
			service.getBooksGraphQL({ page: 1 }).subscribe({ error });

			nextRequest().flush({
				errors: [{ message: 'Bad filter' }],
				data: null,
			});
			vi.advanceTimersByTime(10_000);

			TestBed.inject(HttpTestingController).expectNone('graphql');
			expect(error).toHaveBeenCalledTimes(1);
		});
	});
});
