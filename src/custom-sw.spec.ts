import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	ReadingProgressService,
	SyncQueueItem,
} from '@features/reading/services/reading-progress.service';
import { ServerProgress } from '@models/reading-progress-events.model';
import type { Mock } from 'vitest';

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
	let fetchSpy: Mock;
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
			timestamp: 1000,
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

	const accept = async (
		_url: string,
		{
			body,
		}: {
			body: string;
		},
	) =>
		new Response(
			JSON.stringify({
				data: serverRow({
					...JSON.parse(body),
					updatedAt: SERVER_DATE,
				}),
			}),
		);

	const serverRow = (row: Partial<ServerProgress> = {}): ServerProgress => ({
		chapterId: 'sw-1',
		bookId: 'book-1',
		pageIndex: 5,
		updatedAt: SERVER_DATE as unknown as Date,
		...row,
	});

	const conflict = async (row: Partial<ServerProgress>) =>
		new Response(JSON.stringify({ data: serverRow(row) }), { status: 409 });

	const sentBase = () =>
		JSON.parse(vi.mocked(fetchSpy).mock.lastCall![1].body).baseUpdatedAt;

	const acceptedByPage = () =>
		local.storeServerProgress(serverRow(), USER, {
			pageIndex: 5,
			timestamp: 1000,
		});

	const queuedPages = async () =>
		(await local.getSyncQueue()).map((item) => item.pageIndex);

	const deleteStamps = () =>
		new Promise((resolve, reject) => {
			const request = indexedDB.open('gatuno_db');
			request.onerror = () => reject(request.error);
			request.onsuccess = () => {
				const db = request.result;
				const transaction = db.transaction(
					'progress_stamps',
					'readwrite',
				);
				transaction.objectStore('progress_stamps').clear();
				transaction.oncomplete = () => {
					db.close();
					resolve(undefined);
				};
			};
		});

	beforeAll(async () => {
		source = await (await fetch('/custom-sw.js')).text();
	});

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
		});
		local = TestBed.inject(ReadingProgressService);

		pages = [];
		fetchSpy = vi.fn().mockName('fetch').mockImplementation(accept);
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
		await deleteStamps();
	});

	it('should send to the configured API with the authorization and CSRF headers', async () => {
		const item = await enqueue({ totalPages: 10, completed: true });

		await triggerSync();

		const [url, request] = vi.mocked(fetchSpy).mock.lastCall!;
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
		fetchSpy.mockResolvedValue(new Response(null, { status: 429 }));

		await expect(triggerSync()).rejects.toThrow();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(await queuedPages()).toEqual([5, 5]);
	});

	it('should let an open page send the queue, so that the same progress is not sent twice', async () => {
		await enqueue();
		const hidden: PageStub = {
			visibilityState: 'hidden',
			postMessage: vi.fn().mockName('hidden'),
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
		fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

		await expect(triggerSync()).rejects.toThrow();

		expect(await queuedPages()).toEqual([5]);
	});

	it('should have the browser try again when the server is failing', async () => {
		await enqueue();
		fetchSpy.mockResolvedValue(new Response(null, { status: 503 }));

		await expect(triggerSync()).rejects.toThrow();

		expect(await queuedPages()).toEqual([5]);
	});

	it('should send the last page read, even if an older one was queued by a faster clock', async () => {
		await enqueue({ timestamp: 9000 });
		await local.saveProgress('sw-1', 'book-1', 8, USER, new Date(2000));

		await triggerSync();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(
			JSON.parse(vi.mocked(fetchSpy).mock.lastCall![1].body).pageIndex,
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
		fetchSpy.mockImplementation(async (url, request) => {
			await enqueue({ pageIndex: 6, timestamp: 2000 });
			return accept(url, request);
		});

		await triggerSync();

		expect(await queuedPages()).toEqual([6]);
		expect((await local.getProgress('sw-1', USER))?.syncedAt).toBeNull();
	});

	it('should base the save on the last version received from the server', async () => {
		await local.storeServerProgress(serverRow({ pageIndex: 3 }), USER);
		await enqueue();
		const accepted = '2026-01-01T11:00:00.000Z';
		fetchSpy.mockImplementation(
			async () =>
				new Response(
					JSON.stringify({
						data: serverRow({
							updatedAt: accepted as unknown as Date,
						}),
					}),
				),
		);

		await triggerSync();
		expect(sentBase()).toBe(SERVER_DATE);

		await enqueue({ pageIndex: 6 });
		await triggerSync();
		expect(sentBase()).toBe(accepted);
	});

	it('should give way to the server on a conflict, without sending again', async () => {
		await enqueue();
		fetchSpy.mockImplementation(() => conflict({ pageIndex: 9 }));

		await triggerSync();
		await triggerSync();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(await queuedPages()).toEqual([]);
		expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(9);
		await enqueue({ pageIndex: 10, timestamp: 3000 });
		const next = await local.prepareSend(
			'sw-1',
			{ pageIndex: 10, timestamp: 3000 },
			USER,
		);
		expect(next?.stamp).toEqual(new Date(SERVER_DATE));
	});

	it('should drop the page of a chapter that no longer exists', async () => {
		await enqueue();
		fetchSpy.mockResolvedValue(new Response(null, { status: 404 }));

		await triggerSync();
		await triggerSync();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(await queuedPages()).toEqual([]);
		expect(await local.getProgress('sw-1', USER)).toBeUndefined();
	});

	it('should note once a page that fails many times', async () => {
		await enqueue();
		fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

		for (let attempt = 0; attempt < 3; attempt++) {
			await expect(triggerSync()).rejects.toThrow();
		}

		expect(
			(await local.getProgress('sw-1', USER))?.unansweredPages,
		).toEqual([5]);
	});

	it('should send again over a save of this browser whose answer was lost', async () => {
		await enqueue();
		fetchSpy.mockRejectedValue(new TypeError('answer lost'));
		await expect(triggerSync()).rejects.toThrow();
		await enqueue({ pageIndex: 30, timestamp: 2000 });
		const accepted = '2026-01-01T12:00:00.000Z';
		fetchSpy
			.mockReturnValueOnce(conflict({ pageIndex: 5 }))
			.mockReturnValueOnce(
				Promise.resolve(
					new Response(
						JSON.stringify({
							data: serverRow({
								pageIndex: 30,
								updatedAt: accepted as unknown as Date,
							}),
						}),
					),
				),
			);

		await triggerSync();

		expect(sentBase()).toBe(SERVER_DATE);
		const row = await local.getProgress('sw-1', USER);
		expect(row?.pageIndex).toBe(30);
		expect(row?.syncedAt).toEqual(new Date(accepted));
	});

	it('should keep the notes of the pages turned during the send, which may leave before the next answer', async () => {
		local.setCurrentUser(USER);
		await enqueue();
		local.setOpening('sw-1', USER, 5, true);
		fetchSpy.mockImplementation(async (url, request) => {
			for (const page of [6, 7]) {
				await local.saveProgress(
					'sw-1',
					'book-1',
					page,
					USER,
					new Date(page * 1000),
				);
			}
			return accept(url, request);
		});

		await triggerSync();

		expect(
			(await local.getProgress('sw-1', USER))?.unansweredPages,
		).toEqual([6, 7]);
	});

	it('should not put an older version back over one stored during the send', async () => {
		await enqueue();
		const newer = '2026-01-01T12:00:00.000Z' as unknown as Date;
		fetchSpy.mockImplementation(async (url, request) => {
			await local.storeServerProgress(
				serverRow({ pageIndex: 15, updatedAt: newer }),
				USER,
				undefined,
				'opening',
			);
			return accept(url, request);
		});

		await triggerSync();

		expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(15);
		await local.saveProgress('sw-1', 'book-1', 16, USER, new Date(5000));
		const next = await local.prepareSend(
			'sw-1',
			{ pageIndex: 16, timestamp: 5000 },
			USER,
		);
		expect(next?.stamp).toEqual(new Date(newer));
	});

	describe('after a conflict with an earlier save of this browser', () => {
		const turnTo = (pageIndex: number) =>
			local.saveProgress(
				'sw-1',
				'book-1',
				pageIndex,
				USER,
				new Date(pageIndex * 1000),
			);

		beforeEach(async () => {
			local.setCurrentUser(USER);
			local.setOpening('sw-1', USER, 4, true);
			await turnTo(5);
			await enqueue({ pageIndex: 6, timestamp: 6000 });
		});

		it('should not send again a page that is no longer the one on screen', async () => {
			fetchSpy.mockImplementation(async () => {
				await turnTo(7);
				return conflict({ pageIndex: 5 });
			});

			await triggerSync();

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			const kept = await local.getProgress('sw-1', USER);
			expect(kept?.pageIndex).toBe(7);
			expect(kept?.syncedAt).toBeFalsy();
		});

		const baseOfNextSend = async (pageIndex: number) =>
			(
				await local.prepareSend(
					'sw-1',
					{ pageIndex, timestamp: pageIndex * 1000 },
					USER,
				)
			)?.stamp;
		const openAt = (pageIndex: number, updatedAt: string) =>
			local.storeServerProgress(
				serverRow({
					pageIndex,
					updatedAt: updatedAt as unknown as Date,
				}),
				USER,
				undefined,
				'opening',
			);
		const LATER = '2026-01-01T12:00:00.000Z';

		it('should keep a newer version that an open page stored during the send', async () => {
			fetchSpy.mockImplementation(async () => {
				await openAt(15, LATER);
				await turnTo(16);
				return conflict({ pageIndex: 5 });
			});

			await triggerSync();

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(16);
			expect(await baseOfNextSend(16)).toEqual(new Date(LATER));
		});

		it('should not base the next page on a version newer than the one an open page shows', async () => {
			fetchSpy.mockImplementation(async () => {
				await openAt(8, SERVER_DATE);
				return conflict({
					pageIndex: 5,
					updatedAt: LATER as unknown as Date,
				});
			});

			await triggerSync();
			expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(8);
			await turnTo(9);

			expect(await baseOfNextSend(9)).toEqual(new Date(SERVER_DATE));
		});

		it('should follow another device that saves a page this browser had sent before that conflict', async () => {
			fetchSpy.mockImplementation(async () => {
				await turnTo(7);
				return conflict({ pageIndex: 5 });
			});
			await triggerSync();

			fetchSpy.mockClear();
			fetchSpy.mockImplementation(() =>
				conflict({
					pageIndex: 6,
					updatedAt: LATER as unknown as Date,
				}),
			);
			await triggerSync();

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(6);
		});

		it('should know the page it sent again when that answer is lost', async () => {
			fetchSpy.mockImplementation(async () => {
				if (vi.mocked(fetchSpy).mock.calls.length === 1) {
					return conflict({ pageIndex: 5 });
				}
				throw new TypeError('lost');
			});
			await expect(triggerSync()).rejects.toThrow();
			await turnTo(8);

			fetchSpy.mockClear();
			fetchSpy.mockImplementation(async (url, request) =>
				vi.mocked(fetchSpy).mock.calls.length === 1
					? conflict({
							pageIndex: 6,
							updatedAt: LATER as unknown as Date,
						})
					: accept(url, request),
			);
			await triggerSync();

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(8);
		});

		it('should let a page turned while it sends again be based on the new version', async () => {
			fetchSpy.mockImplementation(async (url, request) => {
				if (vi.mocked(fetchSpy).mock.calls.length === 1) {
					return conflict({ pageIndex: 5 });
				}
				await turnTo(7);
				expect(local.getKnownStamp('sw-1', USER)).toEqual(
					new Date(SERVER_DATE),
				);
				return accept(url, request);
			});

			await triggerSync();

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect((await local.getProgress('sw-1', USER))?.pageIndex).toBe(7);
		});
	});

	it('should remove the local page when the conflict is with a deletion', async () => {
		await enqueue();
		fetchSpy.mockImplementation(() => conflict({ deleted: true }));

		await triggerSync();

		expect(await local.getProgress('sw-1', USER)).toBeUndefined();
	});

	it('should not send a page older than the one a page sent while it waited', async () => {
		await enqueue();
		await navigator.locks
			.request(`gatuno-progress-${USER}_sw-1`, async () => {
				const synced = triggerSync();
				await new Promise((resolve) => setTimeout(resolve, 50));
				await local.saveProgress(
					'sw-1',
					'book-1',
					6,
					USER,
					new Date(2000),
				);
				await local.storeServerProgress(
					serverRow({ pageIndex: 6 }),
					USER,
					{ pageIndex: 6, timestamp: 2000 },
				);
				return { synced };
			})
			.then(({ synced }) => synced);

		expect(fetchSpy).not.toHaveBeenCalled();
		expect(await queuedPages()).toEqual([]);
	});

	it('should wait for the save of the same chapter that a page is sending', async () => {
		await enqueue();
		const steps: string[] = [];
		fetchSpy.mockImplementation((url, request) => {
			steps.push('worker');
			return accept(url, request);
		});
		let finishPage!: () => void;
		const pageSave = navigator.locks.request(
			`gatuno-progress-${USER}_sw-1`,
			() =>
				new Promise<void>((resolve) => {
					finishPage = () => {
						steps.push('page');
						resolve();
					};
				}),
		);
		const synced = triggerSync();
		await new Promise((resolve) => setTimeout(resolve, 50));
		finishPage();
		await Promise.all([pageSave, synced]);

		expect(steps).toEqual(['page', 'worker']);
	});
});
