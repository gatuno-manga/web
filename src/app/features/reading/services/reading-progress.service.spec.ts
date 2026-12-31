import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ReadingProgressService } from './reading-progress.service';

describe('ReadingProgressService pending read marks', () => {
	let service: ReadingProgressService;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [
				ReadingProgressService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
			],
		});
		service = TestBed.inject(ReadingProgressService);
		await service.removePendingReadMarks(['ch-1', 'ch-2'], 'user-a');
		await service.removePendingReadMarks(['ch-1', 'ch-2'], 'user-b');
	});

	it('should never enqueue or return pending read marks for guest users', async () => {
		service.setCurrentUser(null);
		await service.enqueuePendingReadMark('ch-guest');

		const guestMarks = await service.getPendingReadMarks();
		expect(guestMarks).toEqual([]);
	});

	it('should store, scope by userId, and remove pending read marks', async () => {
		service.setCurrentUser('user-a');
		await service.enqueuePendingReadMark('ch-1');
		await service.enqueuePendingReadMark('ch-2');

		service.setCurrentUser('user-b');
		await service.enqueuePendingReadMark('ch-1');

		const userAMarks = await service.getPendingReadMarks('user-a');
		expect(userAMarks.map((m) => m.chapterId).sort()).toEqual([
			'ch-1',
			'ch-2',
		]);

		const userBMarks = await service.getPendingReadMarks('user-b');
		expect(userBMarks.map((m) => m.chapterId)).toEqual(['ch-1']);

		await service.removePendingReadMarks(['ch-1'], 'user-a');
		const remainingUserA = await service.getPendingReadMarks('user-a');
		expect(remainingUserA.map((m) => m.chapterId)).toEqual(['ch-2']);

		const remainingUserB = await service.getPendingReadMarks('user-b');
		expect(remainingUserB.map((m) => m.chapterId)).toEqual(['ch-1']);
	});
});

describe('ReadingProgressService local storage', () => {
	let service: ReadingProgressService;
	const chapters = ['save-1', 'save-2'];

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [
				ReadingProgressService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
			],
		});
		service = TestBed.inject(ReadingProgressService);
		for (const chapter of chapters) {
			await service.deleteProgress(chapter, 'guest');
			await service.deleteProgress(chapter, 'user-a');
		}
	});

	it('should have the page stored when saveProgress resolves, because the tab may close right after', async () => {
		service.setCurrentUser('user-a');
		await service.saveProgress('save-1', 'book-1', 7);

		expect((await service.getProgress('save-1'))?.pageIndex).toBe(7);
	});

	it('should keep the last page of each chapter when saves overlap', async () => {
		service.setCurrentUser('user-a');
		await Promise.all([
			service.saveProgress('save-1', 'book-1', 3),
			service.saveProgress('save-2', 'book-1', 1),
			service.saveProgress('save-1', 'book-1', 4),
		]);

		expect((await service.getProgress('save-1'))?.pageIndex).toBe(4);
		expect((await service.getProgress('save-2'))?.pageIndex).toBe(1);
	});

	it('should have guest progress under the user as soon as the migration resolves', async () => {
		service.setCurrentUser(null);
		await service.saveProgress('save-1', 'book-1', 5);

		await service.migrateGuestProgressToUser('user-a');

		expect((await service.getProgress('save-1', 'user-a'))?.pageIndex).toBe(
			5,
		);
		expect(await service.getProgress('save-1', 'guest')).toBeUndefined();
	});

	it('should compare dates for a row stored before the server date was kept', async () => {
		service.setCurrentUser('user-a');
		const storeOldRow = async (updatedAt: string) => {
			const db = await new Promise<IDBDatabase>((resolve, reject) => {
				const request = indexedDB.open('gatuno_db');
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
			const transaction = db.transaction('reading_progress', 'readwrite');
			transaction.objectStore('reading_progress').put({
				id: 'user-a_save-1',
				chapterId: 'save-1',
				bookId: 'book-1',
				userId: 'user-a',
				pageIndex: 4,
				updatedAt: new Date(updatedAt),
			});
			await new Promise((resolve) => {
				transaction.oncomplete = resolve;
			});
			db.close();
		};
		const remote = {
			chapterId: 'save-1',
			bookId: 'book-1',
			pageIndex: 7,
			updatedAt: new Date('2026-01-02'),
		};

		await storeOldRow('2026-01-03');
		expect((await service.storeServerProgress(remote))?.pageIndex).toBe(4);

		await storeOldRow('2026-01-01');
		expect((await service.storeServerProgress(remote))?.pageIndex).toBe(7);
	});

	it('should not replace a chapter the account already has with the one read as a guest', async () => {
		await service.saveProgress('save-1', 'book-1', 2, 'user-a');
		await service.saveProgress('save-1', 'book-1', 9, 'guest');
		await service.saveProgress('save-2', 'book-1', 4, 'guest');

		await service.migrateGuestProgressToUser('user-a');

		expect((await service.getProgress('save-1', 'user-a'))?.pageIndex).toBe(
			2,
		);
		expect((await service.getProgress('save-2', 'user-a'))?.pageIndex).toBe(
			4,
		);
	});
});
