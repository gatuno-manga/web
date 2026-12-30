import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DownloadProgress, OfflineChapter } from '@models/offline.models';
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
