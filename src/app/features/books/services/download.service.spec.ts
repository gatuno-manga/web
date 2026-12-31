import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { BookBasic, Chapter } from '@models/book.models';
import { DownloadProgress, OfflineChapter } from '@models/offline.models';
import { firstValueFrom } from 'rxjs';
import { DownloadService } from './download.service';

describe('DownloadService', () => {
	let service: DownloadService;

	const chapter = (id: string, bookId: string): OfflineChapter => ({
		id,
		bookId,
		title: id,
		index: 1,
		downloadedAt: new Date(),
		contentType: 'image',
		pages: [new Blob(['page'])],
	});

	const progress = (
		chapterId: string,
		bookId: string,
		current: number,
	): DownloadProgress => ({
		chapterId,
		bookId,
		total: 10,
		current,
		status: 'downloading',
	});

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		service = TestBed.inject(DownloadService);
	});

	it('should hold site updates while a saved book is being erased', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		let heldWhileErasing = false;
		spyOn(service, 'getChaptersByBook').and.callFake(async () => {
			heldWhileErasing = ongoingWork.isWorking();
			return [];
		});

		await service.deleteBook('spec-book-1');

		expect(heldWhileErasing).toBeTrue();
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should hold site updates until a page reaches the device', () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		const clicked = spyOn(HTMLAnchorElement.prototype, 'click');

		service.saveToDevice('/pages/1.webp', '1.webp');
		expect(ongoingWork.isWorking()).toBeTrue();

		TestBed.inject(HttpTestingController)
			.expectOne((request) => request.url.endsWith('/pages/1.webp'))
			.flush(new Blob(['page']));
		expect(clicked).toHaveBeenCalled();
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should hold site updates until a page from another domain reaches the device', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		spyOn(console, 'error');
		spyOn(window, 'fetch').and.rejectWith(new Error('sem rede'));

		service.saveToDevice('https://cdn.test/1.webp', '1.webp');
		expect(ongoingWork.isWorking()).toBeTrue();

		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	describe('isBookDownloaded', () => {
		beforeEach(async () => {
			const db = await (service as any).dbPromise;
			await db.put('chapters', chapter('spec-ch-1', 'spec-book-1'));
		});

		afterEach(async () => {
			const db = await (service as any).dbPromise;
			await db.delete('chapters', 'spec-ch-1');
			db.close();
		});

		it('should be true only for books with a stored chapter', async () => {
			expect(await service.isBookDownloaded('spec-book-1')).toBeTrue();
			expect(await service.isBookDownloaded('spec-book-2')).toBeFalse();
		});

		it('should not read the stored chapters, whose blobs can weigh hundreds of MB', async () => {
			const readsAll = spyOn(
				IDBIndex.prototype,
				'getAll',
			).and.callThrough();

			await service.isBookDownloaded('spec-book-1');

			expect(readsAll).not.toHaveBeenCalled();
		});
	});

	describe('downloadChapter', () => {
		const book = {
			id: 'spec-book-dl',
			title: 'Livro',
			cover: 'https://cdn.test/cover.webp',
			totalChapters: 1,
		} as BookBasic;
		const remote = (data: Partial<Chapter> = {}) =>
			({
				id: 'spec-ch-dl',
				bookId: book.id,
				title: 'Capítulo',
				index: 1,
				contentType: 'image',
				pages: [0, 1, 2, 3, 4].map((index) => ({
					index: String(index),
					path: `https://cdn.test/${index}.webp`,
				})),
				...data,
			}) as Chapter;
		const stored = async () => {
			const saved = await service.getChapter('spec-ch-dl');
			return (
				saved && {
					status: saved.status,
					missingPages: saved.missingPages,
					pages: await Promise.all(
						saved.pages.map((page) => page.text()),
					),
				}
			);
		};
		let unreachable: string[];
		let fetchPage: jasmine.Spy;
		const requested = () =>
			fetchPage.calls.allArgs().map(([url]) => String(url));

		beforeEach(() => {
			spyOn(console, 'warn');
			spyOn(console, 'error');
			unreachable = [];
			fetchPage = spyOn(window, 'fetch').and.callFake(async (url) => {
				const name = String(url).split('/').at(-1) ?? '';
				if (unreachable.includes(name)) throw new Error('sem rede');
				return new Response(name);
			});
		});

		afterEach(async () => {
			const db = await (service as any).dbPromise;
			await db.delete('chapters', 'spec-ch-dl');
			await db.delete('books', book.id);
			db.close();
		});

		it('should not pass off a chapter with missing pages as downloaded', async () => {
			unreachable = ['1.webp', '3.webp'];

			expect(await service.downloadChapter(book, remote())).toBeFalse();

			expect(await stored()).toEqual({
				status: 'partial',
				missingPages: [1, 3],
				pages: ['0.webp', '2.webp', '4.webp'],
			});
			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeFalse();
			const progress = await firstValueFrom(service.downloadProgress$);
			expect(progress.get('spec-ch-dl')?.status).toBe('error');
		});

		it('should fetch only the missing pages when resuming, whatever the order the API sends', async () => {
			unreachable = ['1.webp', '3.webp'];
			await service.downloadChapter(book, remote());
			unreachable = [];
			fetchPage.calls.reset();

			const shuffled = remote({ pages: [...remote().pages].reverse() });
			expect(await service.downloadChapter(book, shuffled)).toBeTrue();

			expect(requested().sort()).toEqual([
				'https://cdn.test/1.webp',
				'https://cdn.test/3.webp',
			]);
			expect(await stored()).toEqual({
				status: 'completed',
				missingPages: undefined,
				pages: ['0.webp', '1.webp', '2.webp', '3.webp', '4.webp'],
			});
			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeTrue();
		});

		it('should start over when the chapter has another number of pages now', async () => {
			unreachable = ['1.webp'];
			await service.downloadChapter(book, remote());
			unreachable = [];
			fetchPage.calls.reset();

			await service.downloadChapter(
				book,
				remote({ pages: remote().pages.slice(0, 3) }),
			);

			expect(requested().length).toBe(3);
			expect((await stored())?.pages.length).toBe(3);
		});

		it('should save nothing when no content was obtained', async () => {
			unreachable = [0, 1, 2, 3, 4].map((index) => `${index}.webp`);
			const empty = [
				remote(),
				remote({ pages: [] }),
				remote({ contentType: 'text', content: undefined }),
				remote({ contentType: 'document', documentPath: undefined }),
			];

			for (const chapter of empty) {
				await expectAsync(
					service.downloadChapter(book, chapter),
				).toBeRejected();
				expect(await stored()).toBeUndefined();
			}
		});

		it('should keep chapters saved by older versions, which have no status', async () => {
			const db = await (service as any).dbPromise;
			await db.put('chapters', chapter('spec-ch-dl', book.id));

			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeTrue();
			expect(await service.downloadChapter(book, remote())).toBeTrue();
			expect(fetchPage).not.toHaveBeenCalled();
		});
	});

	describe('getBookDownloadProgress', () => {
		const emissionsFor = (bookId: string) => {
			const emissions: DownloadProgress[][] = [];
			service
				.getBookDownloadProgress(bookId)
				.subscribe((value) => emissions.push(value));
			return emissions;
		};
		const tick = (value: DownloadProgress) =>
			(service as any).updateProgress(value.chapterId, value);

		it('should emit nothing to a book while another one is downloading', () => {
			const idleBook = emissionsFor('idle');

			tick(progress('ch-1', 'busy', 1));
			tick(progress('ch-1', 'busy', 2));

			expect(idleBook).toEqual([[]]);
		});

		it('should emit every step of the book that is downloading', () => {
			const busyBook = emissionsFor('busy');

			tick(progress('ch-1', 'busy', 1));
			tick(progress('ch-1', 'busy', 2));
			tick(progress('ch-2', 'busy', 1));

			expect(
				busyBook.map((chapters) => chapters.map((c) => c.current)),
			).toEqual([[], [1], [2], [2, 1]]);
		});

		it('should emit an empty list when the book is deleted', async () => {
			const busyBook = emissionsFor('busy');
			tick(progress('ch-1', 'busy', 1));

			await service.deleteBook('busy');

			expect(busyBook.at(-1)).toEqual([]);
		});
	});
});
