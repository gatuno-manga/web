import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	ReadingProgressService,
	SyncQueueItem,
} from '@features/reading/services/reading-progress.service';
import { RemoteReadingProgress } from '@models/reading-progress-events.model';

interface PageStub {
	visibilityState: DocumentVisibilityState;
	postMessage: (data: unknown, ports: MessagePort[]) => void;
}

describe('custom-sw Background Sync', () => {
	const USER = 'user-sw';
	const API = 'https://api.example.com/api/users/me/reading-progress';
	const SERVER_DATE = '2026-01-01T10:00:00.000Z';
	let source: string;
	let local: ReadingProgressService;
	let pages: PageStub[];
	let fetchSpy: jasmine.Spy;
	let triggerSync: () => Promise<void>;

	const tokenExpiringIn = (seconds: number, sub = USER) =>
		[
			btoa(JSON.stringify({ alg: 'HS256' })),
			btoa(
				JSON.stringify({
					sub,
					exp: Math.floor(Date.now() / 1000) + seconds,
				}),
			),
			'sig',
		].join('.');

	const enqueue = async (item: Partial<SyncQueueItem> = {}) => {
		const queued: SyncQueueItem = {
			chapterId: 'sw-1',
			bookId: 'book-1',
			pageIndex: 5,
			timestamp: 1_000,
			userId: USER,
			accessToken: tokenExpiringIn(60),
			csrfToken: 'csrf-1',
			url: API,
			...item,
		};
		await local.saveProgress(
			queued.chapterId,
			queued.bookId,
			queued.pageIndex,
			USER,
			new Date(queued.timestamp),
			queued,
		);
		await local.enqueueSync(queued);
		return queued;
	};

	const accept = async (_url: string, { body }: { body: string }) =>
		new Response(
			JSON.stringify({
				data: { ...JSON.parse(body), updatedAt: SERVER_DATE },
			}),
		);

	const acceptedByPage = () =>
		local.storeServerProgress(
			{
				chapterId: 'sw-1',
				bookId: 'book-1',
				pageIndex: 5,
				updatedAt: new Date(SERVER_DATE),
			} as RemoteReadingProgress,
			USER,
			{ pageIndex: 5, timestamp: 1_000 },
		);

	const queuedPages = async () =>
		(await local.getSyncQueue()).map((item) => item.pageIndex);

	beforeAll(async () => {
		source = await (await fetch('/custom-sw.js')).text();
	});

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
		});
		local = TestBed.inject(ReadingProgressService);

		pages = [];
		fetchSpy = jasmine.createSpy('fetch').and.callFake(accept);
		let onSync: (event: unknown) => void = () => {};
		const worker = {
			addEventListener: (_type: string, listener: typeof onSync) => {
				onSync = listener;
			},
			clients: { matchAll: async () => pages },
		};
		new Function('self', 'importScripts', 'fetch', source)(
			worker,
			() => {},
			fetchSpy,
		);
		triggerSync = () =>
			new Promise((resolve, reject) => {
				onSync({
					tag: 'sync-reading-progress',
					waitUntil: (work: Promise<void>) =>
						work.then(resolve, reject),
				});
			});
	});

	// Os outros testes usam o mesmo banco.
	afterEach(async () => {
		for (const chapterId of ['sw-1', 'sw-2']) {
			await local.removeFromSyncQueue(chapterId);
			await local.deleteProgress(chapterId, USER);
		}
	});

	it('should send to the configured API with the authorization and CSRF headers', async () => {
		const item = await enqueue({ totalPages: 10, completed: true });

		await triggerSync();

		const [url, request] = fetchSpy.calls.mostRecent().args;
		expect(url).toBe(API);
		expect(request.headers).toEqual({
			'Content-Type': 'application/json',
			Authorization: `Bearer ${item.accessToken}`,
			'x-csrf-token': 'csrf-1',
		});
		// A API recusa com 400 qualquer campo que não conhece.
		expect(JSON.parse(request.body)).toEqual({
			chapterId: 'sw-1',
			bookId: 'book-1',
			pageIndex: 5,
			totalPages: 10,
			completed: true,
		});
		expect(await queuedPages()).toEqual([]);
		expect((await local.getProgress('sw-1', USER))?.syncedAt).toEqual(
			new Date(SERVER_DATE),
		);
	});

	it('should leave an expired token for the page, because only it can renew the session', async () => {
		await enqueue({ accessToken: tokenExpiringIn(-60) });

		await triggerSync();

		expect(fetchSpy).not.toHaveBeenCalled();
		expect(await queuedPages()).toEqual([5]);
	});

	it('should not send with the token of another account', async () => {
		await enqueue({ accessToken: tokenExpiringIn(60, 'user-other') });

		await triggerSync();

		expect(fetchSpy).not.toHaveBeenCalled();
		expect(await queuedPages()).toEqual([5]);
	});

	it('should stop and try later when the server asks to slow down', async () => {
		await enqueue();
		await enqueue({ chapterId: 'sw-2' });
		fetchSpy.and.resolveTo(new Response(null, { status: 429 }));

		await expectAsync(triggerSync()).toBeRejected();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(await queuedPages()).toEqual([5, 5]);
	});

	it('should let an open page send the queue, so that the same progress is not sent twice', async () => {
		await enqueue();
		const hidden: PageStub = {
			visibilityState: 'hidden',
			postMessage: jasmine.createSpy('hidden'),
		};
		const visible: PageStub = {
			visibilityState: 'visible',
			postMessage: async (data, [port]) => {
				expect(data).toEqual({
					type: 'background-sync',
					tag: 'sync-reading-progress',
				});
				await acceptedByPage();
				port.postMessage('done');
			},
		};
		pages = [hidden, visible];

		await triggerSync();

		expect(hidden.postMessage).not.toHaveBeenCalled();
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(await queuedPages()).toEqual([]);
	});

	it('should fail when the network does, so that the browser tries again', async () => {
		await enqueue();
		fetchSpy.and.rejectWith(new TypeError('Failed to fetch'));

		await expectAsync(triggerSync()).toBeRejected();

		expect(await queuedPages()).toEqual([5]);
	});

	it('should have the browser try again when the server is failing', async () => {
		await enqueue();
		fetchSpy.and.resolveTo(new Response(null, { status: 503 }));

		await expectAsync(triggerSync()).toBeRejected();

		expect(await queuedPages()).toEqual([5]);
	});

	it('should send the last page read, even if an older one was queued by a faster clock', async () => {
		await enqueue({ timestamp: 9_000 });
		await local.saveProgress('sw-1', 'book-1', 8, USER, new Date(2_000));

		await triggerSync();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(
			JSON.parse(fetchSpy.calls.mostRecent().args[1].body).pageIndex,
		).toBe(8);
		expect(await local.getUnsentProgress(USER)).toEqual([]);
	});

	it('should not send a page another tab had accepted before it was queued', async () => {
		const item = await enqueue();
		await acceptedByPage();
		await local.enqueueSync(item);

		await triggerSync();

		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('should keep a page turned while the previous one was being sent', async () => {
		await enqueue();
		fetchSpy.and.callFake(async (url, request) => {
			await enqueue({ pageIndex: 6, timestamp: 2_000 });
			return accept(url, request);
		});

		await triggerSync();

		expect(await queuedPages()).toEqual([6]);
		expect((await local.getProgress('sw-1', USER))?.syncedAt).toBeNull();
	});
});
