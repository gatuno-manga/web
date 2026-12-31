import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { PLATFORM_ID, signal, WritableSignal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { httpClientResponseInterceptor } from '@core/interceptors/http-client-response.interceptor';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { EMPTY, of, Subject } from 'rxjs';
import { ReadingProgressService } from './reading-progress.service';
import { ReadingProgressSyncService } from './reading-progress-sync.service';
import { UnifiedReadingProgressService } from './unified-reading-progress.service';

describe('UnifiedReadingProgressService react to userIdSignal', () => {
	let readingService: UnifiedReadingProgressService;
	let userIdSignal = signal<string | null>(null);

	let localProgressSpy: jasmine.SpyObj<ReadingProgressService>;
	let syncServiceSpy: jasmine.SpyObj<ReadingProgressSyncService>;

	beforeEach(() => {
		userIdSignal = signal<string | null>(null);

		localProgressSpy = jasmine.createSpyObj('ReadingProgressService', [
			'setCurrentUser',
			'migrateGuestProgressToUser',
			'getUnsentProgress',
			'saveProgress',
			'deleteProgress',
			'removeTokensFromQueue',
		]);
		localProgressSpy.getUnsentProgress.and.resolveTo([]);
		localProgressSpy.migrateGuestProgressToUser.and.returnValue(
			Promise.resolve(),
		);

		syncServiceSpy = jasmine.createSpyObj(
			'ReadingProgressSyncService',
			[
				'connect',
				'disconnect',
				'syncAll',
				'uploadProgress',
				'markChapterRead',
				'flushPendingReadMarks',
				'syncPendingChanges',
			],
			{
				progressSynced$: new Subject(),
				progressDeleted$: new Subject(),
			},
		);
		syncServiceSpy.syncAll.and.returnValue(Promise.resolve());
		syncServiceSpy.uploadProgress.and.returnValue(Promise.resolve());
		syncServiceSpy.markChapterRead.and.returnValue(Promise.resolve());
		syncServiceSpy.flushPendingReadMarks.and.returnValue(Promise.resolve());

		const userTokenSpy = {
			userIdSignal: userIdSignal.asReadonly(),
			hasValidAccessTokenSignal: signal(false).asReadonly(),
			hasValidAccessToken: false,
		};

		TestBed.configureTestingModule({
			providers: [
				UnifiedReadingProgressService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{ provide: ReadingProgressService, useValue: localProgressSpy },
				{
					provide: ReadingProgressSyncService,
					useValue: syncServiceSpy,
				},
				{ provide: UserTokenService, useValue: userTokenSpy },
			],
		});

		readingService = TestBed.inject(UnifiedReadingProgressService);
	});

	it('trocar userIdSignal de null para um id chama onUserLogin, e voltar para null chama onUserLogout', async () => {
		spyOn(readingService, 'onUserLogin').and.callThrough();
		spyOn(readingService, 'onUserLogout').and.callThrough();

		// Trocar userIdSignal de null para um id
		userIdSignal.set('user-123');
		TestBed.flushEffects();

		expect(readingService.onUserLogin).toHaveBeenCalledTimes(1);
		expect(readingService.onUserLogout).not.toHaveBeenCalled();

		// Voltar userIdSignal para null
		userIdSignal.set(null);
		TestBed.flushEffects();

		expect(readingService.onUserLogout).toHaveBeenCalledTimes(1);
	});

	it('should hold site updates until the history read as a guest is sent', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		let finishSync!: () => void;
		spyOn(readingService, 'onUserLogin').and.returnValue(
			new Promise((resolve) => {
				finishSync = resolve;
			}),
		);

		userIdSignal.set('user-123');
		TestBed.flushEffects();
		expect(ongoingWork.isWorking()).toBeTrue();

		finishSync();
		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('markChapterRead delega para syncService', async () => {
		await readingService.markChapterRead('ch-auth');
		expect(syncServiceSpy.markChapterRead).toHaveBeenCalledWith('ch-auth');
	});

	it('onUserLogin dispara flushPendingReadMarks no syncService', async () => {
		const userToken = TestBed.inject(UserTokenService) as unknown as {
			accessToken: string | null;
		};
		const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
		const payload = btoa(JSON.stringify({ sub: 'user-123' }));
		userToken.accessToken = `${header}.${payload}.sig`;

		await readingService.onUserLogin();

		expect(syncServiceSpy.flushPendingReadMarks).toHaveBeenCalledTimes(1);
	});

	it('inicialização com token válido define usuário antes de chamar flushPendingReadMarks', () => {
		const callOrder: string[] = [];
		localProgressSpy.setCurrentUser.and.callFake((id) => {
			callOrder.push(`setCurrentUser:${id}`);
		});
		syncServiceSpy.flushPendingReadMarks.and.callFake(() => {
			callOrder.push('flushPendingReadMarks');
			return Promise.resolve();
		});

		const userToken = TestBed.inject(UserTokenService) as unknown as {
			accessToken: string | null;
			hasValidAccessToken: boolean;
		};
		const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
		const payload = btoa(JSON.stringify({ sub: 'user-startup' }));
		userToken.accessToken = `${header}.${payload}.sig`;
		userToken.hasValidAccessToken = true;

		// Instancia novamente para exercitar initializeUser() no construtor
		TestBed.runInInjectionContext(() => {
			new UnifiedReadingProgressService(
				'browser' as unknown as object,
				localProgressSpy,
				syncServiceSpy,
				userToken as unknown as UserTokenService,
			);
		});

		expect(callOrder).toEqual([
			'setCurrentUser:user-startup',
			'flushPendingReadMarks',
		]);
	});
});

describe('UnifiedReadingProgressService pending sync', () => {
	let service: UnifiedReadingProgressService;
	let localProgressSpy: jasmine.SpyObj<ReadingProgressService>;
	let syncServiceSpy: jasmine.SpyObj<ReadingProgressSyncService>;
	const userId = signal<string | null>('user-1');

	const sentPages = () =>
		syncServiceSpy.saveProgress.calls
			.allArgs()
			.map(([data]) => `${data.chapterId}:${data.pageIndex}`);

	const setVisibility = (state: DocumentVisibilityState) => {
		visibilitySpy.and.returnValue(state);
		document.dispatchEvent(new Event('visibilitychange'));
	};
	let visibilitySpy: jasmine.Spy;

	beforeEach(() => {
		userId.set('user-1');
		visibilitySpy = spyOnProperty(
			document,
			'visibilityState',
		).and.returnValue('visible');
		localProgressSpy = jasmine.createSpyObj('ReadingProgressService', [
			'setCurrentUser',
			'getCurrentUserId',
			'saveProgress',
			'removeTokensFromQueue',
		]);
		localProgressSpy.saveProgress.and.resolveTo();
		syncServiceSpy = jasmine.createSpyObj(
			'ReadingProgressSyncService',
			[
				'saveProgress',
				'flushPendingReadMarks',
				'syncPendingChanges',
				'disconnect',
			],
			{ progressSynced$: new Subject(), progressDeleted$: new Subject() },
		);
		syncServiceSpy.saveProgress.and.resolveTo();

		TestBed.configureTestingModule({
			providers: [
				UnifiedReadingProgressService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{ provide: ReadingProgressService, useValue: localProgressSpy },
				{
					provide: ReadingProgressSyncService,
					useValue: syncServiceSpy,
				},
				{
					provide: UserTokenService,
					useValue: {
						userIdSignal: userId,
						hasValidAccessToken: true,
					},
				},
			],
		});
		service = TestBed.inject(UnifiedReadingProgressService);
		TestBed.tick();
	});

	it('should send the pending page when the tab closes, even before the local write finishes', fakeAsync(() => {
		localProgressSpy.saveProgress.and.returnValue(new Promise(() => {}));
		service.saveProgress('ch-1', 'book-1', 25);

		window.dispatchEvent(new Event('pagehide'));

		expect(sentPages()).toEqual(['ch-1:25']);
		tick(10_000);
		expect(sentPages()).toEqual(['ch-1:25']);
	}));

	it('should send the pending page when the tab is hidden, but not when it comes back', fakeAsync(() => {
		service.saveProgress('ch-1', 'book-1', 25);

		setVisibility('visible');
		expect(sentPages()).toEqual([]);

		setVisibility('hidden');
		expect(sentPages()).toEqual(['ch-1:25']);
		tick(10_000);
	}));

	it('should send only the last page of a chapter after the wait', fakeAsync(() => {
		service.saveProgress('ch-1', 'book-1', 1);
		tick(5_000);
		service.saveProgress('ch-1', 'book-1', 2);
		tick(9_999);
		expect(sentPages()).toEqual([]);

		tick(1);
		expect(sentPages()).toEqual(['ch-1:2']);
	}));

	it('should not lose the page of the previous chapter when another one starts', fakeAsync(() => {
		service.saveProgress('ch-1', 'book-1', 9);
		service.saveProgress('ch-2', 'book-1', 1);
		window.dispatchEvent(new Event('pagehide'));

		expect(sentPages()).toEqual(['ch-1:9', 'ch-2:1']);
		tick(10_000);
	}));

	it('should replace the pending page of the chapter being completed and keep the one of another', fakeAsync(() => {
		service.saveProgress('ch-1', 'book-1', 8);
		service.saveProgressImmediate('ch-1', 'book-1', 9, 10, true);
		tick(10_000);
		expect(sentPages()).toEqual(['ch-1:9']);

		service.saveProgress('ch-2', 'book-1', 3);
		service.saveProgressImmediate('ch-3', 'book-1', 9, 10, true);
		tick(10_000);
		expect(sentPages()).toEqual(['ch-1:9', 'ch-2:3', 'ch-3:9']);
	}));

	it('should not lose a page turned while the previous one is being sent', fakeAsync(() => {
		let finishRequest: () => void = () => {};
		syncServiceSpy.saveProgress.and.returnValue(
			new Promise((resolve) => {
				finishRequest = resolve;
			}),
		);
		service.saveProgress('ch-1', 'book-1', 1);
		tick(10_000);
		service.saveProgress('ch-1', 'book-1', 2);
		finishRequest();
		tick(10_000);

		expect(sentPages()).toEqual(['ch-1:1', 'ch-1:2']);
	}));

	it('should not send pending progress after the user signed out', fakeAsync(() => {
		service.saveProgress('ch-1', 'book-1', 25);
		userId.set(null);
		TestBed.tick();

		window.dispatchEvent(new Event('pagehide'));
		tick(10_000);

		expect(sentPages()).toEqual([]);
	}));
});

const storeRowOfTheOldSite = async (
	chapterId: string,
	userId: string,
	pageIndex: number,
) => {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const open = indexedDB.open('gatuno_db');
		open.onsuccess = () => resolve(open.result);
		open.onerror = () => reject(open.error);
	});
	const transaction = db.transaction('reading_progress', 'readwrite');
	transaction.objectStore('reading_progress').put({
		id: `${userId}_${chapterId}`,
		chapterId,
		bookId: 'book-1',
		userId,
		pageIndex,
		updatedAt: new Date('2026-01-01'),
	});
	await new Promise((resolve) => {
		transaction.oncomplete = resolve;
	});
	db.close();
};

describe('UnifiedReadingProgressService following the server', () => {
	const API = 'users/me/reading-progress';
	const T1 = '2026-01-01T10:00:00.000Z';
	const T2 = '2026-01-01T12:00:00.000Z';
	let service: UnifiedReadingProgressService;
	let local: ReadingProgressService;
	let http: HttpTestingController;
	let wentOnline$: Subject<void>;
	let refreshTokens: jasmine.Spy;
	let session: {
		accessToken: string;
		userIdSignal: WritableSignal<string | null>;
		hasValidAccessToken: boolean;
		hasValidRefreshToken: boolean;
		refreshTokens: jasmine.Spy;
	};

	const serverRow = (pageIndex: number, updatedAt: string) => ({
		id: 'row-1',
		chapterId: 'follow-1',
		bookId: 'book-1',
		pageIndex,
		updatedAt,
	});

	const request = async (method: string, url: string) => {
		for (let attempt = 0; attempt < 100; attempt++) {
			const [found] = http.match({ method, url });
			if (found) return found;
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		throw new Error(`${method} ${url} was not sent`);
	};

	const saveAndSync = async (pageIndex: number, updatedAt: string) => {
		const saved = service.saveProgressImmediate(
			'follow-1',
			'book-1',
			pageIndex,
		);
		(await request('POST', API)).flush({
			data: serverRow(pageIndex, updatedAt),
		});
		await saved;
	};

	const openWithServerAt = async (pageIndex: number, updatedAt: string) => {
		const opened = service.getProgress('follow-1');
		(await request('GET', `${API}/chapter/follow-1`)).flush({
			data: serverRow(pageIndex, updatedAt),
		});
		return (await opened)?.pageIndex;
	};

	beforeEach(async () => {
		const token = [
			btoa(JSON.stringify({ alg: 'HS256' })),
			btoa(JSON.stringify({ sub: 'user-follow' })),
			'sig',
		].join('.');
		wentOnline$ = new Subject();
		refreshTokens = jasmine
			.createSpy('refreshTokens')
			.and.returnValue(of({ accessToken: 'renewed' }));
		session = {
			accessToken: token,
			userIdSignal: signal<string | null>('user-follow'),
			hasValidAccessToken: true,
			hasValidRefreshToken: true,
			refreshTokens,
		};
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(
					withInterceptors([httpClientResponseInterceptor]),
				),
				provideHttpClientTesting(),
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{
					provide: MqttService,
					useValue: {
						connected$: EMPTY,
						progressSynced$: EMPTY,
						disconnect: () => {},
					},
				},
				{
					provide: NetworkStatusService,
					useValue: { wentOnline$, isOffline: () => false },
				},
				{
					provide: UserTokenService,
					useValue: session,
				},
			],
		});
		service = TestBed.inject(UnifiedReadingProgressService);
		local = TestBed.inject(ReadingProgressService);
		http = TestBed.inject(HttpTestingController);
	});

	// O serviço envia ao iniciar o que encontrar pendente do teste anterior.
	afterEach(async () => {
		// A migração também traz o que outros testes leram sem conta.
		for (const { chapterId } of await local.getAllProgress('user-follow')) {
			await local.deleteProgress(chapterId, 'user-follow');
		}
		for (const { chapterId } of await local.getSyncQueue()) {
			await local.removeFromSyncQueue(chapterId);
		}
	});

	it('should open at the page read later on another device and keep it for offline use', async () => {
		await saveAndSync(3, T1);

		expect(await openWithServerAt(9, T2)).toBe(9);
		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
	});

	it('should follow another device that went back, because the newest wins and not the highest page', async () => {
		await saveAndSync(9, T1);

		expect(await openWithServerAt(2, T2)).toBe(2);
		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(2);
	});

	it('should keep a page this browser has not sent yet, whatever the server has', async () => {
		await saveAndSync(3, T1);
		await local.saveProgress('follow-1', 'book-1', 5);

		expect(await openWithServerAt(9, '2100-01-01T00:00:00.000Z')).toBe(5);
		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(5);
	});

	it('should ignore a list fetched before a newer save was accepted', async () => {
		const synced = service.syncAll();
		const list = await request('GET', API);
		await saveAndSync(9, T2);

		list.flush({ data: [serverRow(3, T1)] });
		await synced;

		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
	});

	it('should still treat as unsent a page turned while the previous one was being sent', async () => {
		const saved = service.saveProgressImmediate('follow-1', 'book-1', 3);
		const sent = await request('POST', API);
		await local.saveProgress(
			'follow-1',
			'book-1',
			4,
			undefined,
			new Date(Date.now() + 1_000),
		);
		sent.flush({ data: serverRow(3, T1) });
		await saved;

		expect(await openWithServerAt(3, T1)).toBe(4);
	});

	it('should follow the server for every chapter in the login sync, except the unsent ones', async () => {
		await saveAndSync(9, T1);
		await local.saveProgress('follow-2', 'book-1', 1);

		const synced = service.syncAll();
		(await request('GET', API)).flush({
			data: [
				serverRow(2, T2),
				{ ...serverRow(8, T2), chapterId: 'follow-2' },
			],
		});
		await synced;

		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(2);
		expect((await local.getProgress('follow-2'))?.pageIndex).toBe(1);
	});

	it('should keep a page the login upload could not settle, because nobody else has it', async () => {
		await saveAndSync(10, T1);
		await local.saveProgress('follow-1', 'book-1', 30);

		const uploaded = service.syncLocalHistoryToServer();
		(await request('POST', `${API}/sync`)).flush({
			data: {
				synced: [],
				conflicts: [{ remote: serverRow(10, T1) }],
				lastSyncAt: T2,
			},
		});
		await uploaded;

		expect(await local.getProgress('follow-1')).toEqual(
			jasmine.objectContaining({ pageIndex: 30, syncedAt: null }),
		);
	});

	it('should open at the page of another device when the token expired but the session is alive', async () => {
		await saveAndSync(3, T1);
		session.hasValidAccessToken = false;

		const opened = service.getProgress('follow-1');
		(await request('GET', `${API}/chapter/follow-1`)).flush(null, {
			status: 401,
			statusText: 'Unauthorized',
		});
		(await request('GET', `${API}/chapter/follow-1`)).flush({
			data: serverRow(9, T2),
		});

		expect((await opened)?.pageIndex).toBe(9);
		expect(refreshTokens).toHaveBeenCalledTimes(1);
	});

	it('should not leave the tab without requests when the token takes long to renew', async () => {
		await saveAndSync(3, T1);
		Object.assign(TestBed.inject(ReadingProgressSyncService), {
			OPENING_WAIT_MS: 30,
		});
		const renewed = new Subject<{ accessToken: string }>();
		refreshTokens.and.returnValue(renewed);
		const expire = async (url: string) =>
			(await request('GET', url)).flush(null, {
				status: 401,
				statusText: 'Unauthorized',
			});

		const opened = service.getProgress('follow-1');
		await expire(`${API}/chapter/follow-1`);
		expect((await opened)?.pageIndex).toBe(3);
		const synced = service.syncAll();
		await expire(API);

		renewed.next({ accessToken: 'renewed' });
		(await request('GET', `${API}/chapter/follow-1`)).flush({
			data: serverRow(9, T2),
		});
		(await request('GET', API)).flush({ data: [] });
		await synced;
		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
	});

	it('should send at login the chapter completed offline as completed', async () => {
		const saved = service.saveProgressImmediate(
			'follow-1',
			'book-1',
			9,
			10,
			true,
		);
		(await request('POST', API)).error(new ProgressEvent('offline'));
		await saved;

		const uploaded = service.syncLocalHistoryToServer();
		const upload = await request('POST', `${API}/sync`);
		expect(upload.request.body.progress).toEqual([
			jasmine.objectContaining({
				pageIndex: 9,
				totalPages: 10,
				completed: true,
			}),
		]);
		upload.flush({ data: { synced: [], conflicts: [], lastSyncAt: T1 } });
		await uploaded;
	});

	it('should stop the login upload when the account changes between batches', async () => {
		spyOn(service, 'onUserLogin').and.resolveTo();
		spyOn(local, 'getAllProgress').and.resolveTo(
			Array.from({ length: 501 }, (_, i) => ({
				id: `user-follow_bulk-${i}`,
				chapterId: `bulk-${i}`,
				bookId: 'book-1',
				userId: 'user-follow',
				pageIndex: 1,
				updatedAt: new Date(T1),
			})),
		);

		const uploaded = service.syncLocalHistoryToServer();
		const first = await request('POST', `${API}/sync`);
		(
			TestBed.inject(UserTokenService).userIdSignal as WritableSignal<
				string | null
			>
		).set('user-other');
		first.flush({ data: { synced: [], conflicts: [], lastSyncAt: T1 } });
		await uploaded;

		http.expectNone(`${API}/sync`);
	});

	it('should not send the last page of an account with the session of the next one', async () => {
		spyOn(service, 'onUserLogin').and.resolveTo();
		TestBed.tick();
		await service.saveProgress('follow-1', 'book-1', 7);

		session.userIdSignal.set('user-other');
		TestBed.tick();
		window.dispatchEvent(new Event('pagehide'));
		await new Promise((resolve) => setTimeout(resolve, 20));

		http.expectNone(API);
		expect(await local.getUnsentProgress('user-follow')).toEqual([
			jasmine.objectContaining({ pageIndex: 7 }),
		]);
	});

	it('should upload at login only what the server has not accepted, even with a wrong clock', async () => {
		await saveAndSync(3, T1);
		await local.saveProgress(
			'follow-2',
			'book-1',
			6,
			undefined,
			new Date('2000-01-01'),
		);

		const uploaded = service.syncLocalHistoryToServer();
		const upload = await request('POST', `${API}/sync`);
		expect(
			upload.request.body.progress.map(
				(row: { chapterId: string }) => row.chapterId,
			),
		).toEqual(['follow-2']);
		upload.flush({
			data: {
				synced: [{ ...serverRow(6, T1), chapterId: 'follow-2' }],
				conflicts: [],
				lastSyncAt: T1,
			},
		});
		await uploaded;

		await service.syncLocalHistoryToServer();
		http.expectNone(`${API}/sync`);
	});

	it('should tell the server the date it gave, because this clock can be wrong', async () => {
		const synced = service.syncAll();
		(await request('GET', API)).flush({
			data: [serverRow(1, T1), serverRow(2, T2)],
		});
		await synced;
		await local.saveProgress('follow-1', 'book-1', 5);

		const uploaded = service.syncLocalHistoryToServer();
		const upload = await request('POST', `${API}/sync`);
		expect(upload.request.body.lastSyncAt).toEqual(new Date(T2));
		upload.flush({ data: { synced: [], conflicts: [], lastSyncAt: T2 } });
		await uploaded;
	});

	it('should split a history larger than the server takes at once', async () => {
		const sizes: number[] = [];
		const rows = Array.from({ length: 501 }, (_, i) => ({
			id: `user-follow_bulk-${i}`,
			chapterId: `bulk-${i}`,
			bookId: 'book-1',
			userId: 'user-follow',
			pageIndex: 1,
			updatedAt: new Date(T1),
		}));
		spyOn(local, 'getAllProgress').and.resolveTo(rows);

		const uploaded = service.syncLocalHistoryToServer();
		for (let batch = 0; batch < 2; batch++) {
			const upload = await request('POST', `${API}/sync`);
			sizes.push(upload.request.body.progress.length);
			upload.flush({
				data: { synced: [], conflicts: [], lastSyncAt: T1 },
			});
		}
		await uploaded;

		expect(sizes).toEqual([500, 1]);
	});

	it('should not leave tokens in the queue after the user signed out, but keep the pages with their reader', async () => {
		const { accessToken } = session;
		const queued = {
			bookId: 'book-1',
			pageIndex: 9,
			timestamp: 1,
			accessToken,
			csrfToken: 'csrf-1',
		};
		await local.enqueueSync({
			...queued,
			chapterId: 'follow-1',
			userId: 'user-follow',
		});
		await local.enqueueSync({ ...queued, chapterId: 'follow-2' });

		session.userIdSignal.set(null);
		TestBed.tick();
		await new Promise((resolve) => setTimeout(resolve, 50));

		const queue = await local.getSyncQueue();
		expect(JSON.stringify(queue)).not.toContain(accessToken);
		expect(JSON.stringify(queue)).not.toContain('csrf-1');
		expect(
			(await local.getUnsentProgress('user-follow')).map(
				(item) => item.chapterId,
			),
		).toEqual(['follow-1', 'follow-2']);
	});

	describe('when the account changes while something is being read or stored', () => {
		const signInAsOther = () => {
			session.userIdSignal.set('user-other');
			TestBed.tick();
		};
		const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

		beforeEach(() => {
			spyOn(service, 'onUserLogin').and.callFake(async () =>
				local.setCurrentUser('user-other'),
			);
			TestBed.tick();
		});

		it('should not upload the history of one account with the session of another', async () => {
			await local.saveProgress('follow-1', 'book-1', 7);

			const uploaded = service.syncLocalHistoryToServer();
			signInAsOther();
			await uploaded;

			http.expectNone(`${API}/sync`);
		});

		it('should not send the last page of a chapter as read by another account', async () => {
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				9,
				10,
				true,
			);
			signInAsOther();
			await saved;

			http.expectNone(API);
			expect(await local.getUnsentProgress('user-follow')).toEqual([
				jasmine.objectContaining({ pageIndex: 9, completed: true }),
			]);
		});

		it('should not store what another account read when a chapter opens', async () => {
			const opened = service.getProgress('follow-1');
			signInAsOther();
			await settle();

			http.expectNone(`${API}/chapter/follow-1`);
			await opened;
		});

		it('should not mark chapters as read for another account', async () => {
			await local.enqueuePendingReadMark('follow-1');
			const flushed = TestBed.inject(
				ReadingProgressSyncService,
			).flushPendingReadMarks();
			signInAsOther();
			await settle();

			http.expectNone(() => true);
			await flushed;
			await local.removePendingReadMarks(['follow-1'], 'user-follow');
		});
	});

	describe('completed chapters', () => {
		const completeOffline = async () => {
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				9,
				10,
				true,
			);
			(await request('POST', API)).error(new ProgressEvent('offline'));
			await saved;
		};
		const flush = () =>
			TestBed.inject(ReadingProgressSyncService).syncPendingChanges();

		it('should be sent alone when the login upload answers with the same page not completed', async () => {
			await saveAndSync(9, T1);
			await completeOffline();

			const uploaded = service.syncLocalHistoryToServer();
			(await request('POST', `${API}/sync`)).flush({
				data: {
					synced: [{ ...serverRow(9, T1), completed: false }],
					conflicts: [],
					lastSyncAt: T2,
				},
			});
			await uploaded;

			const flushed = flush();
			const sent = await request('POST', API);
			expect(sent.request.body.completed).toBeTrue();
			// Mesmo sem confirmação, o envio individual encerra o assunto.
			sent.flush({ data: { ...serverRow(9, T2), completed: false } });
			await flushed;
			await flush();
			http.expectNone(API);
		});

		it('should stay completed when the reader goes back before it is sent', async () => {
			await completeOffline();
			const goneBack = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				3,
			);
			(await request('POST', API)).flush({
				data: { ...serverRow(3, T1), completed: false },
			});
			await goneBack;

			const flushed = flush();
			const sent = await request('POST', API);
			expect(sent.request.body).toEqual(
				jasmine.objectContaining({
					pageIndex: 3,
					totalPages: 10,
					completed: true,
				}),
			);
			sent.flush({ data: { ...serverRow(3, T2), completed: true } });
			await flushed;
			expect(await local.getUnsentProgress('user-follow')).toEqual([]);
		});

		type Row = { page: number; completed?: boolean };
		const done = (page: number): Row => ({ page, completed: true });
		const open = (page: number): Row => ({ page });
		const migrations: { guest: Row; account?: Row; expected: Row }[] = [
			{ guest: open(5), expected: open(5) },
			{ guest: done(5), expected: done(5) },
			{ guest: open(2), account: open(5), expected: open(5) },
			{ guest: open(5), account: open(5), expected: open(5) },
			{ guest: open(8), account: open(5), expected: open(8) },
			{ guest: done(2), account: open(5), expected: done(5) },
			{ guest: done(5), account: open(5), expected: done(5) },
			{ guest: done(8), account: open(5), expected: done(8) },
			{ guest: open(2), account: done(5), expected: done(5) },
			{ guest: open(5), account: done(5), expected: done(5) },
			{ guest: open(8), account: done(5), expected: done(8) },
			{ guest: done(2), account: done(5), expected: done(5) },
			{ guest: done(5), account: done(5), expected: done(5) },
			{ guest: done(8), account: done(5), expected: done(8) },
		];
		for (const { guest, account, expected } of migrations) {
			const name = (row?: Row) =>
				row
					? `${row.page}${row.completed ? ' completed' : ''}`
					: 'none';
			it(`should turn guest ${name(guest)} and account ${name(account)} into ${name(expected)}`, async () => {
				const store = (row: Row, userId: string) =>
					local.saveProgress(
						'follow-1',
						'book-1',
						row.page,
						userId,
						undefined,
						{ totalPages: 10, completed: row.completed },
					);
				if (account) await store(account, 'user-follow');
				await store(guest, 'guest');

				await local.migrateGuestProgressToUser('user-follow');

				const row = await local.getProgress('follow-1', 'user-follow');
				expect(row?.pageIndex).toBe(expected.page);
				expect(row?.completed).toBe(expected.completed);
				expect(row?.totalPages).toBe(10);
				expect(await local.getProgress('follow-1', 'guest')).toBe(
					undefined,
				);
			});
		}

		it('should be kept from the guest when the account has the same page', async () => {
			await saveAndSync(9, T1);
			await local.saveProgress(
				'follow-1',
				'book-1',
				9,
				'guest',
				undefined,
				{ totalPages: 10, completed: true },
			);

			await local.migrateGuestProgressToUser('user-follow');

			expect(await local.getUnsentProgress('user-follow')).toContain(
				jasmine.objectContaining({ pageIndex: 9, completed: true }),
			);
		});
	});

	describe('when the network comes back', () => {
		const queueCompletedChapter = async () => {
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				9,
				10,
				true,
			);
			(await request('POST', API)).error(new ProgressEvent('offline'));
			await saved;
		};

		const untilSent = async (chapterId: string) => {
			for (let attempt = 0; attempt < 100; attempt++) {
				const row = await local.getProgress(chapterId);
				if (row?.syncedAt) return;
				await new Promise((resolve) => setTimeout(resolve, 5));
			}
			throw new Error(`${chapterId} is still unsent`);
		};

		it('should renew the expired token before it sends the queue', async () => {
			await queueCompletedChapter();

			wentOnline$.next();
			(await request('POST', API)).flush(null, {
				status: 401,
				statusText: 'Unauthorized',
			});
			const retried = await request('POST', API);
			expect(refreshTokens).toHaveBeenCalledTimes(1);
			expect(retried.request.headers.get('Authorization')).toBe(
				'Bearer renewed',
			);
			expect(retried.request.body).toEqual(
				jasmine.objectContaining({ pageIndex: 9, completed: true }),
			);
			retried.flush({ data: serverRow(9, T1) });
			await untilSent('follow-1');

			expect(await local.getSyncQueue()).toEqual([]);
		});

		it('should send a page that was only stored locally, because the site was closed before sending it', async () => {
			await local.saveProgress('follow-1', 'book-1', 4);

			wentOnline$.next();
			const sent = await request('POST', API);
			expect(sent.request.body.pageIndex).toBe(4);
			sent.flush({ data: serverRow(4, T1) });
			await untilSent('follow-1');
		});

		it('should not send the progress of another account that used this browser', async () => {
			await local.enqueueSync({
				chapterId: 'follow-2',
				bookId: 'book-1',
				pageIndex: 7,
				timestamp: 1,
				userId: 'user-other',
				accessToken: 'token',
			});
			await local.saveProgress('follow-1', 'book-1', 4);

			wentOnline$.next();
			const sent = await request('POST', API);
			expect(sent.request.body.chapterId).toBe('follow-1');
			sent.flush({ data: serverRow(4, T1) });
			await untilSent('follow-1');
			await new Promise((resolve) => setTimeout(resolve, 20));

			http.expectNone(API);
		});

		const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

		const answerWith = async (
			status: number,
			body: object | null = null,
		) => {
			(await request('POST', API)).flush(body, {
				status,
				statusText: 'Refused',
			});
			await settled();
		};

		for (const status of [400, 403, 404, 422]) {
			it(`should not send again a page refused with ${status}, but keep it here and send the next one`, async () => {
				await queueCompletedChapter();
				wentOnline$.next();
				await answerWith(status);

				wentOnline$.next();
				await settled();
				http.expectNone(API);
				expect((await local.getProgress('follow-1'))?.pageIndex).toBe(
					9,
				);

				await local.saveProgress('follow-1', 'book-1', 10);
				wentOnline$.next();
				const next = await request('POST', API);
				expect(next.request.body.pageIndex).toBe(10);
				next.flush({ data: serverRow(10, T1) });
				await untilSent('follow-1');
			});
		}

		it('should follow another device after a refusal, but not the version the page was read on', async () => {
			await saveAndSync(3, T1);
			await local.saveProgress('follow-1', 'book-1', 5);
			wentOnline$.next();
			await answerWith(403);

			expect(await openWithServerAt(3, T1)).toBe(5);
			expect(await openWithServerAt(50, T2)).toBe(50);
		});

		it('should try a refused page again in the next session, still as completed', async () => {
			await queueCompletedChapter();
			wentOnline$.next();
			await answerWith(403);

			local.setCurrentUser('user-follow');
			wentOnline$.next();
			const retried = await request('POST', API);
			expect(retried.request.body).toEqual(
				jasmine.objectContaining({ pageIndex: 9, completed: true }),
			);
			retried.flush({ data: serverRow(9, T1) });
			await untilSent('follow-1');
		});

		it('should send the last page read, not the one with the latest date, because the clock can step back', async () => {
			const now = Date.now();
			await local.saveProgress('follow-1', 'book-1', 8);
			await local.enqueueSync({
				chapterId: 'follow-1',
				bookId: 'book-1',
				pageIndex: 5,
				timestamp: now + 3_600_000,
				userId: 'user-follow',
			});

			wentOnline$.next();
			const sent = await request('POST', API);
			expect(sent.request.body.pageIndex).toBe(8);
			sent.flush({ data: serverRow(8, T1) });
			await untilSent('follow-1');
			await settled();
			http.expectNone(API);
			expect(await local.getSyncQueue()).toEqual([]);
		});

		it('should keep unsent a page stored after the clock stepped back during a save', async () => {
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				5,
			);
			const sent = await request('POST', API);
			await local.saveProgress(
				'follow-1',
				'book-1',
				8,
				undefined,
				new Date('2000-01-01'),
			);
			sent.flush({ data: serverRow(5, T1) });
			await saved;

			expect(await local.getUnsentProgress('user-follow')).toEqual([
				jasmine.objectContaining({ pageIndex: 8 }),
			]);
		});

		it('should send again a page refused only for its CSRF token', async () => {
			await queueCompletedChapter();
			wentOnline$.next();
			await answerWith(403, { code: 'CSRF_TOKEN_INVALID' });

			wentOnline$.next();
			(await request('POST', API)).flush({ data: serverRow(9, T1) });
			await untilSent('follow-1');
		});

		it('should stop when the server asks to slow down and send everything at the next chance', async () => {
			await local.saveProgress('follow-1', 'book-1', 4);
			await local.saveProgress('follow-2', 'book-1', 5);
			wentOnline$.next();
			await answerWith(429);
			http.expectNone(API);

			wentOnline$.next();
			for (const chapterId of ['follow-1', 'follow-2']) {
				(await request('POST', API)).flush({
					data: { ...serverRow(4, T1), chapterId },
				});
				await untilSent(chapterId);
			}
		});

		it('should send one by one the pages of the old site when the account may not upload in bulk', async () => {
			await storeRowOfTheOldSite('follow-1', 'user-follow', 4);
			await local.enqueueSync({
				chapterId: 'follow-1',
				bookId: 'book-1',
				pageIndex: 4,
				timestamp: 1,
				completed: true,
				accessToken: session.accessToken,
			});

			const uploaded = service.syncLocalHistoryToServer();
			(await request('POST', `${API}/sync`)).flush(null, {
				status: 403,
				statusText: 'Forbidden',
			});
			await uploaded;
			wentOnline$.next();

			const sent = await request('POST', API);
			expect(sent.request.body).toEqual(
				jasmine.objectContaining({ pageIndex: 4, completed: true }),
			);
			sent.flush({ data: serverRow(4, T1) });
			await untilSent('follow-1');
		});
	});
});
