import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { PLATFORM_ID, signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { httpClientResponseInterceptor } from '@core/interceptors/http-client-response.interceptor';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import {
	BookProgressDeletedEvent,
	ProgressDeletedEvent,
	ServerProgress,
} from '@models/reading-progress-events.model';
import { EMPTY, of, Subject } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { ReadingProgressService } from './reading-progress.service';
import { ReadingProgressSyncService } from './reading-progress-sync.service';
import { UnifiedReadingProgressService } from './unified-reading-progress.service';

describe('UnifiedReadingProgressService react to userIdSignal', () => {
	let readingService: UnifiedReadingProgressService;
	let userIdSignal = signal<string | null>(null);

	let localProgressSpy: MockedObject<ReadingProgressService>;
	let syncServiceSpy: MockedObject<ReadingProgressSyncService>;

	beforeEach(() => {
		userIdSignal = signal<string | null>(null);

		localProgressSpy = {
			setCurrentUser: vi
				.fn()
				.mockName('ReadingProgressService.setCurrentUser'),
			migrateGuestProgressToUser: vi
				.fn()
				.mockName('ReadingProgressService.migrateGuestProgressToUser'),
			getUnsentProgress: vi
				.fn()
				.mockName('ReadingProgressService.getUnsentProgress'),
			saveProgress: vi
				.fn()
				.mockName('ReadingProgressService.saveProgress'),
			deleteProgress: vi
				.fn()
				.mockName('ReadingProgressService.deleteProgress'),
			removeTokensFromQueue: vi
				.fn()
				.mockName('ReadingProgressService.removeTokensFromQueue'),
		} as unknown as MockedObject<ReadingProgressService>;
		localProgressSpy.getUnsentProgress.mockResolvedValue([]);
		localProgressSpy.migrateGuestProgressToUser.mockResolvedValue(
			undefined,
		);

		syncServiceSpy = {
			connect: vi.fn().mockName('ReadingProgressSyncService.connect'),
			disconnect: vi
				.fn()
				.mockName('ReadingProgressSyncService.disconnect'),
			syncAll: vi.fn().mockName('ReadingProgressSyncService.syncAll'),
			uploadProgress: vi
				.fn()
				.mockName('ReadingProgressSyncService.uploadProgress'),
			markChapterRead: vi
				.fn()
				.mockName('ReadingProgressSyncService.markChapterRead'),
			flushPendingReadMarks: vi
				.fn()
				.mockName('ReadingProgressSyncService.flushPendingReadMarks'),
			syncPendingChanges: vi
				.fn()
				.mockName('ReadingProgressSyncService.syncPendingChanges'),
		} as unknown as MockedObject<ReadingProgressSyncService>;
		syncServiceSpy.syncAll.mockResolvedValue(undefined);
		syncServiceSpy.uploadProgress.mockResolvedValue(undefined);
		syncServiceSpy.markChapterRead.mockResolvedValue(undefined);
		syncServiceSpy.flushPendingReadMarks.mockResolvedValue(undefined);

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
		vi.spyOn(readingService, 'onUserLogin');
		vi.spyOn(readingService, 'onUserLogout');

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
		vi.spyOn(readingService, 'onUserLogin').mockReturnValue(
			new Promise((resolve) => {
				finishSync = resolve;
			}),
		);

		userIdSignal.set('user-123');
		TestBed.flushEffects();
		expect(ongoingWork.isWorking()).toBe(true);

		finishSync();
		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBe(false);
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
		localProgressSpy.setCurrentUser.mockImplementation((id) => {
			callOrder.push(`setCurrentUser:${id}`);
		});
		syncServiceSpy.flushPendingReadMarks.mockImplementation(() => {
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
	let localProgressSpy: MockedObject<ReadingProgressService>;
	let syncServiceSpy: MockedObject<ReadingProgressSyncService>;
	const userId = signal<string | null>('user-1');

	const sentPages = () =>
		vi
			.mocked(syncServiceSpy.saveProgress)
			.mock.calls.map(([data]) => `${data.chapterId}:${data.pageIndex}`);

	const setVisibility = (state: DocumentVisibilityState) => {
		visibilitySpy.mockReturnValue(state);
		document.dispatchEvent(new Event('visibilitychange'));
	};
	let visibilitySpy: Mock;

	beforeEach(() => {
		userId.set('user-1');
		visibilitySpy = vi
			.spyOn(document, 'visibilityState', 'get')
			.mockReturnValue('visible');
		localProgressSpy = {
			setCurrentUser: vi
				.fn()
				.mockName('ReadingProgressService.setCurrentUser'),
			getCurrentUserId: vi
				.fn()
				.mockName('ReadingProgressService.getCurrentUserId'),
			saveProgress: vi
				.fn()
				.mockName('ReadingProgressService.saveProgress'),
			removeTokensFromQueue: vi
				.fn()
				.mockName('ReadingProgressService.removeTokensFromQueue'),
		} as unknown as MockedObject<ReadingProgressService>;
		localProgressSpy.saveProgress.mockResolvedValue(undefined);
		syncServiceSpy = {
			saveProgress: vi
				.fn()
				.mockName('ReadingProgressSyncService.saveProgress'),
			flushPendingReadMarks: vi
				.fn()
				.mockName('ReadingProgressSyncService.flushPendingReadMarks'),
			syncPendingChanges: vi
				.fn()
				.mockName('ReadingProgressSyncService.syncPendingChanges'),
			disconnect: vi
				.fn()
				.mockName('ReadingProgressSyncService.disconnect'),
		} as unknown as MockedObject<ReadingProgressSyncService>;
		syncServiceSpy.saveProgress.mockResolvedValue(undefined);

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

	it('should send the pending page when the tab closes, even before the local write finishes', async () => {
		vi.useFakeTimers();
		localProgressSpy.saveProgress.mockReturnValue(new Promise(() => {}));
		service.saveProgress('ch-1', 'book-1', 25);

		window.dispatchEvent(new Event('pagehide'));

		expect(sentPages()).toEqual(['ch-1:25']);
		await vi.advanceTimersByTimeAsync(10000);
		expect(sentPages()).toEqual(['ch-1:25']);
		// Só assim o envio não espera nada: ao fechar, o que vem depois não roda.
		expect(vi.mocked(syncServiceSpy.saveProgress).mock.lastCall![1]).toBe(
			true,
		);
	});

	it('should send the pending page when the tab is hidden, but not when it comes back', async () => {
		vi.useFakeTimers();
		service.saveProgress('ch-1', 'book-1', 25);

		setVisibility('visible');
		expect(sentPages()).toEqual([]);

		setVisibility('hidden');
		expect(sentPages()).toEqual(['ch-1:25']);
		await vi.advanceTimersByTimeAsync(10000);
	});

	it('should send only the last page of a chapter after the wait', async () => {
		vi.useFakeTimers();
		service.saveProgress('ch-1', 'book-1', 1);
		await vi.advanceTimersByTimeAsync(5000);
		service.saveProgress('ch-1', 'book-1', 2);
		await vi.advanceTimersByTimeAsync(9999);
		expect(sentPages()).toEqual([]);

		await vi.advanceTimersByTimeAsync(1);
		expect(sentPages()).toEqual(['ch-1:2']);
	});

	it('should not lose the page of the previous chapter when another one starts', async () => {
		vi.useFakeTimers();
		service.saveProgress('ch-1', 'book-1', 9);
		service.saveProgress('ch-2', 'book-1', 1);
		window.dispatchEvent(new Event('pagehide'));

		expect(sentPages()).toEqual(['ch-1:9', 'ch-2:1']);
		await vi.advanceTimersByTimeAsync(10000);
	});

	it('should replace the pending page of the chapter being completed and keep the one of another', async () => {
		vi.useFakeTimers();
		service.saveProgress('ch-1', 'book-1', 8);
		service.saveProgressImmediate('ch-1', 'book-1', 9, 10, true);
		await vi.advanceTimersByTimeAsync(10000);
		expect(sentPages()).toEqual(['ch-1:9']);

		service.saveProgress('ch-2', 'book-1', 3);
		service.saveProgressImmediate('ch-3', 'book-1', 9, 10, true);
		await vi.advanceTimersByTimeAsync(10000);
		expect(sentPages()).toEqual(['ch-1:9', 'ch-2:3', 'ch-3:9']);
	});

	it('should not lose a page turned while the previous one is being sent', async () => {
		vi.useFakeTimers();
		let finishRequest: () => void = () => {};
		syncServiceSpy.saveProgress.mockReturnValue(
			new Promise((resolve) => {
				finishRequest = resolve;
			}),
		);
		service.saveProgress('ch-1', 'book-1', 1);
		await vi.advanceTimersByTimeAsync(10000);
		service.saveProgress('ch-1', 'book-1', 2);
		finishRequest();
		await vi.advanceTimersByTimeAsync(10000);

		expect(sentPages()).toEqual(['ch-1:1', 'ch-1:2']);
	});

	it('should not send pending progress after the user signed out', async () => {
		vi.useFakeTimers();
		service.saveProgress('ch-1', 'book-1', 25);
		userId.set(null);
		TestBed.tick();

		window.dispatchEvent(new Event('pagehide'));
		await vi.advanceTimersByTimeAsync(10000);

		expect(sentPages()).toEqual([]);
	});
});

const storeRowOfTheOldSite = async (
	chapterId: string,
	userId: string,
	pageIndex: number,
	syncedAt?: Date,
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
		syncedAt,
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
	const T3 = '2026-01-01T14:00:00.000Z';
	let isOffline: boolean;
	let service: UnifiedReadingProgressService;
	let local: ReadingProgressService;
	let http: HttpTestingController;
	let wentOnline$: Subject<void>;
	let progressSynced$: Subject<ServerProgress>;
	let progressDeleted$: Subject<ProgressDeletedEvent>;
	let bookProgressDeleted$: Subject<BookProgressDeletedEvent>;
	let refreshTokens: Mock;
	let session: {
		accessToken: string;
		userIdSignal: WritableSignal<string | null>;
		hasValidAccessToken: boolean;
		hasValidRefreshToken: boolean;
		refreshTokens: Mock;
	};

	const serverRow = (pageIndex: number, updatedAt: string) => ({
		id: 'row-1',
		chapterId: 'follow-1',
		bookId: 'book-1',
		pageIndex,
		// O JSON da API traz a data como texto.
		updatedAt: updatedAt as unknown as Date,
	});

	const clearStore = (database: string, store: string) =>
		new Promise<void>((resolve, reject) => {
			const opening = indexedDB.open(database);
			opening.onerror = () => reject(opening.error);
			opening.onsuccess = () => {
				const db = opening.result;
				const transaction = db.transaction(store, 'readwrite');
				transaction.objectStore(store).clear();
				transaction.oncomplete = () => {
					db.close();
					resolve();
				};
			};
		});

	const refuse = (
		sent: Awaited<ReturnType<typeof request>>,
		row: ServerProgress,
	) =>
		sent.flush(
			{ statusCode: 409, data: row },
			{ status: 409, statusText: 'Conflict' },
		);

	const request = async (method: string, url: string) => {
		for (let attempt = 0; attempt < 1000; attempt++) {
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
			btoa(JSON.stringify({ sub: 'user-follow', exp: 9999999999 })),
			'sig',
		].join('.');
		wentOnline$ = new Subject();
		isOffline = false;
		progressSynced$ = new Subject();
		progressDeleted$ = new Subject();
		bookProgressDeleted$ = new Subject();
		refreshTokens = vi
			.fn()
			.mockName('refreshTokens')
			.mockReturnValue(of({ accessToken: 'renewed' }));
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
						progressSynced$,
						progressDeleted$,
						bookProgressDeleted$,
						disconnect: () => {},
					},
				},
				{
					provide: NetworkStatusService,
					useValue: { wentOnline$, isOffline: () => isOffline },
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
		const opened = service.getProgress('follow-1');
		(await request('GET', `${API}/chapter/follow-1`)).flush({ data: null });
		await opened;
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
		await clearStore('gatuno_db', 'progress_stamps');
		await clearStore('GatunoSyncDB', 'keyval');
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

	it('should open at a page this browser has not sent yet while the server has nothing new', async () => {
		await saveAndSync(3, T1);
		await local.saveProgress('follow-1', 'book-1', 5);

		expect(await openWithServerAt(3, T1)).toBe(5);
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
			new Date(Date.now() + 1000),
		);
		sent.flush({ data: serverRow(3, T1) });
		await saved;

		expect(await openWithServerAt(3, T1)).toBe(4);
	});

	it('should follow the server for every chapter in the login sync, except the unsent ones', async () => {
		await saveAndSync(9, T1);
		local.setOpening('follow-2', 'user-follow', undefined, true);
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

	it('should send the page read offline on top of the last save of this account at login', async () => {
		await saveAndSync(10, T1);
		await local.saveProgress('follow-1', 'book-1', 30);

		const uploaded = service.syncLocalHistoryToServer();
		const upload = await request('POST', `${API}/sync`);
		expect(upload.request.body.progress).toEqual([
			expect.objectContaining({
				pageIndex: 30,
				baseUpdatedAt: new Date(T1),
			}),
		]);
		upload.flush({
			data: {
				synced: [],
				results: [
					{ index: 0, status: 'saved', progress: serverRow(30, T2) },
				],
				cursor: null,
			},
		});
		await uploaded;

		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(30);
		expect(await local.getUnsentProgress('user-follow')).toEqual([]);
	});

	it('should follow the server after it settles a bulk upload', async () => {
		await local.saveProgress('follow-1', 'book-1', 5);

		const uploaded = service.syncLocalHistoryToServer();
		(await request('POST', `${API}/sync`)).flush({
			data: {
				synced: [],
				results: [
					{
						index: 0,
						status: 'conflict',
						progress: serverRow(8, T1),
					},
				],
				cursor: null,
			},
		});
		await uploaded;

		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(8);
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
		const renewed = new Subject<{
			accessToken: string;
		}>();
		refreshTokens.mockReturnValue(renewed);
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
			expect.objectContaining({
				pageIndex: 9,
				totalPages: 10,
				completed: true,
			}),
		]);
		upload.flush({ data: { synced: [], conflicts: [], lastSyncAt: T1 } });
		await uploaded;
	});

	it('should stop the login upload when the account changes between batches', async () => {
		vi.spyOn(service, 'onUserLogin').mockResolvedValue(undefined);
		vi.spyOn(local, 'getAllProgress').mockResolvedValue(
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
		vi.spyOn(service, 'onUserLogin').mockResolvedValue(undefined);
		TestBed.tick();
		await service.saveProgress('follow-1', 'book-1', 7);

		session.userIdSignal.set('user-other');
		TestBed.tick();
		window.dispatchEvent(new Event('pagehide'));
		await new Promise((resolve) => setTimeout(resolve, 20));

		http.expectNone(API);
		expect(await local.getUnsentProgress('user-follow')).toEqual([
			expect.objectContaining({ pageIndex: 7 }),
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
				synced: [],
				results: [
					{
						index: 0,
						status: 'accepted',
						progress: {
							...serverRow(6, T1),
							chapterId: 'follow-2',
						},
					},
				],
				cursor: T1,
			},
		});
		await uploaded;

		await service.syncLocalHistoryToServer();
		http.expectNone(`${API}/sync`);
	});

	it('should send the versions and the cursor the server gave in the login upload', async () => {
		await saveAndSync(3, T1);
		await local.saveProgress('follow-1', 'book-1', 5);
		await local.saveProgress('follow-2', 'book-1', 6);

		const first = service.syncLocalHistoryToServer();
		const upload = await request('POST', `${API}/sync`);
		const { progress, lastSyncAt } = upload.request.body;
		expect(lastSyncAt).toBeUndefined();
		expect(
			progress.map((row: { chapterId: string; baseUpdatedAt?: Date }) => [
				row.chapterId,
				row.baseUpdatedAt,
			]),
		).toEqual([
			['follow-1', new Date(T1)],
			['follow-2', undefined],
		]);
		upload.flush({
			data: {
				synced: [{ ...serverRow(5, T2), deleted: true }],
				results: [
					{
						index: 0,
						status: 'accepted',
						progress: serverRow(5, T1),
					},
					{
						index: 1,
						status: 'rejected',
						reason: 'chapter_not_found',
					},
				],
				cursor: T2,
			},
		});
		await first;

		expect(await local.getProgress('follow-1')).toBeUndefined();
		expect(await local.getUnsentProgress('user-follow')).toEqual([]);

		await local.saveProgress('follow-1', 'book-1', 7);
		const second = service.syncLocalHistoryToServer();
		const next = await request('POST', `${API}/sync`);
		expect(next.request.body.lastSyncAt).toEqual(new Date(T2));
		expect(next.request.body.progress[0].baseUpdatedAt).toEqual(
			new Date(T2),
		);
		next.flush({ data: { synced: [], results: [], cursor: T2 } });
		await second;
	});

	it('should drop at login only the pages of chapters that no longer exist', async () => {
		await local.saveProgress('follow-1', 'book-1', 4);
		await local.saveProgress('follow-2', 'book-1', 5);

		const uploaded = service.syncLocalHistoryToServer();
		(await request('POST', `${API}/sync`)).flush({
			data: {
				synced: [],
				results: [
					{
						index: 0,
						status: 'rejected',
						reason: 'chapter_not_found',
					},
					{ index: 1, status: 'rejected', reason: 'invalid' },
				],
				cursor: null,
			},
		});
		await uploaded;

		expect(await local.getProgress('follow-1')).toBeUndefined();
		expect((await local.getProgress('follow-2'))?.pageIndex).toBe(5);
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
		vi.spyOn(local, 'getAllProgress').mockResolvedValue(rows);

		const uploaded = service.syncLocalHistoryToServer();
		for (let batch = 0; batch < 2; batch++) {
			const upload = await request('POST', `${API}/sync`);
			sizes.push(upload.request.body.progress.length);
			upload.flush({
				data: { synced: [], results: [], cursor: T1 },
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
			vi.spyOn(service, 'onUserLogin').mockImplementation(async () =>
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
				expect.objectContaining({ pageIndex: 9, completed: true }),
			]);
		});

		it('should not store what another account read when a chapter opens', async () => {
			const opened = service.getProgress('follow-1');
			const sent = await request('GET', `${API}/chapter/follow-1`);
			signInAsOther();
			sent.flush({ data: serverRow(9, T1) });
			await opened;

			expect(
				await local.getProgress('follow-1', 'user-follow'),
			).toBeUndefined();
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
				expect.objectContaining({
					pageIndex: 3,
					totalPages: 10,
					completed: true,
				}),
			);
			sent.flush({ data: { ...serverRow(3, T2), completed: true } });
			await flushed;
			expect(await local.getUnsentProgress('user-follow')).toEqual([]);
		});

		type Row = {
			page: number;
			completed?: boolean;
		};
		const done = (page: number): Row => ({ page, completed: true });
		const open = (page: number): Row => ({ page });
		const migrations: {
			guest: Row;
			account?: Row;
			expected: Row;
		}[] = [
			{ guest: open(5), expected: open(5) },
			{ guest: done(5), expected: done(5) },
			{ guest: open(2), account: open(5), expected: open(5) },
			{ guest: open(5), account: open(5), expected: open(5) },
			{ guest: open(8), account: open(5), expected: open(5) },
			{ guest: done(2), account: open(5), expected: open(5) },
			{ guest: done(5), account: open(5), expected: open(5) },
			{ guest: done(8), account: open(5), expected: open(5) },
			{ guest: open(2), account: done(5), expected: done(5) },
			{ guest: open(5), account: done(5), expected: done(5) },
			{ guest: open(8), account: done(5), expected: done(5) },
			{ guest: done(2), account: done(5), expected: done(5) },
			{ guest: done(5), account: done(5), expected: done(5) },
			{ guest: done(8), account: done(5), expected: done(5) },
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
	});

	it('should base each save on the answer to the one before, one at a time', async () => {
		const save = (pageIndex: number) =>
			service.saveProgressImmediate('follow-1', 'book-1', pageIndex);
		const first = save(1);
		const sentFirst = await request('POST', API);
		expect(sentFirst.request.body.baseUpdatedAt).toBeUndefined();
		// Outra página fica salva enquanto a primeira ainda viaja.
		await new Promise((resolve) => setTimeout(resolve, 5));
		const second = save(2);
		await new Promise((resolve) => setTimeout(resolve, 50));
		http.expectNone(API);

		sentFirst.flush({ data: serverRow(1, T1) });
		const sentSecond = await request('POST', API);
		expect(sentSecond.request.body.pageIndex).toBe(2);
		expect(sentSecond.request.body.baseUpdatedAt).toEqual(new Date(T1));
		sentSecond.flush({ data: serverRow(2, T2) });
		await Promise.all([first, second]);
	});

	it('should not send a page waiting for its turn with the session of another account', async () => {
		vi.spyOn(service, 'onUserLogin').mockResolvedValue(undefined);
		const first = service.saveProgressImmediate('follow-1', 'book-1', 1);
		const sentFirst = await request('POST', API);
		await new Promise((resolve) => setTimeout(resolve, 5));
		const second = service.saveProgressImmediate('follow-1', 'book-1', 2);
		await new Promise((resolve) => setTimeout(resolve, 50));

		session.userIdSignal.set('user-other');
		sentFirst.flush({ data: serverRow(1, T1) });
		await Promise.all([first, second]);

		http.expectNone(API);
		expect(await local.getUnsentProgress('user-follow')).toEqual([
			expect.objectContaining({ pageIndex: 2 }),
		]);
		expect((await local.getSyncQueue())[0].accessToken).toBeUndefined();
	});

	it('should learn the version of a page accepted before versions were kept', async () => {
		await storeRowOfTheOldSite('follow-1', 'user-follow', 3, new Date(T1));

		expect(await openWithServerAt(3, T1)).toBe(3);

		expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T1));
	});

	it('should send the page on screen again after a conflict, on top of the new version', async () => {
		const saved = service.saveProgressImmediate('follow-1', 'book-1', 5);
		refuse(await request('POST', API), serverRow(9, T1));

		const resent = await request('POST', API);
		expect(resent.request.body.pageIndex).toBe(5);
		expect(resent.request.body.baseUpdatedAt).toEqual(new Date(T1));
		resent.flush({ data: serverRow(5, T2) });
		await saved;

		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(5);
		expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T2));
	});

	it('should follow the server after a second conflict instead of trying for ever', async () => {
		const saved = service.saveProgressImmediate('follow-1', 'book-1', 5);
		refuse(await request('POST', API), serverRow(8, T1));
		refuse(await request('POST', API), serverRow(9, T2));
		await saved;

		http.expectNone(API);
		expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
		expect(await local.getUnsentProgress('user-follow')).toEqual([]);
	});

	it('should drop the save of a chapter that no longer exists', async () => {
		const saved = service.saveProgressImmediate('follow-1', 'book-1', 5);
		(await request('POST', API)).flush(null, {
			status: 404,
			statusText: 'Not Found',
		});
		await saved;

		expect(await local.getProgress('follow-1')).toBeUndefined();
		expect(await local.getSyncQueue()).toEqual([]);
	});

	describe('which page wins', () => {
		const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
		// O documento que sai leva junto a trava do capítulo; aqui ela é solta no
		// fim do teste, ou os seguintes esperariam por ela para sempre.
		let releaseLocks: (() => void)[] = [];
		const neverStored = () =>
			new Promise<undefined>((resolve) => {
				releaseLocks.push(() => resolve(undefined));
			});
		afterEach(async () => {
			for (const release of releaseLocks) release();
			releaseLocks = [];
			await settled();
		});
		const save = (pageIndex: number, completed?: boolean) =>
			service.saveProgressImmediate(
				'follow-1',
				'book-1',
				pageIndex,
				undefined,
				completed,
			);
		const storedPage = async () =>
			(await local.getProgress('follow-1'))?.pageIndex;
		const saveWithoutAnswer = async (
			pageIndex: number,
			completed?: boolean,
		) => {
			const saved = save(pageIndex, completed);
			(await request('POST', API)).error(new ProgressEvent('lost'));
			await saved;
		};
		const readOffline = async (...pages: number[]) => {
			isOffline = true;
			for (const page of pages) await saveWithoutAnswer(page);
			isOffline = false;
		};
		const failToOpen = async () => {
			const opened = service.getProgress('follow-1');
			(await request('GET', `${API}/chapter/follow-1`)).flush(null, {
				status: 503,
				statusText: 'Unavailable',
			});
			return (await opened)?.pageIndex;
		};
		const migrate = async (pageIndex: number) => {
			// Outros testes deixam no mesmo banco o que leram sem conta.
			for (const { chapterId } of await local.getGuestProgress()) {
				await local.deleteProgress(chapterId, 'guest');
			}
			local.setCurrentUser(null);
			await local.saveProgress('follow-1', 'book-1', pageIndex);
			local.setCurrentUser('user-follow');
			await local.migrateGuestProgressToUser('user-follow');
		};
		const expectResent = async (pageIndex: number, base: string) => {
			const resent = await request('POST', API);
			expect(resent.request.body.pageIndex).toBe(pageIndex);
			expect(resent.request.body.baseUpdatedAt).toEqual(new Date(base));
			resent.flush({ data: serverRow(pageIndex, T3) });
			await settled();
			http.expectNone(API);
			expect(await storedPage()).toBe(pageIndex);
			expect(await local.getUnsentProgress('user-follow')).toEqual([]);
		};

		it('should keep the pages read offline over a save of this browser whose answer was lost', async () => {
			await saveWithoutAnswer(6);
			await readOffline(7, 30);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(6, T1));

			await expectResent(30, T1);
		});

		it('should also know its own save when the tab closed before the answer', async () => {
			void service.saveProgress('follow-1', 'book-1', 6);
			window.dispatchEvent(new Event('pagehide'));
			const [sent] = http.match({ method: 'POST', url: API });
			await settled();
			sent.error(new ProgressEvent('closed'));
			await readOffline(30);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(6, T1));

			await expectResent(30, T1);
		});

		it('should know its own save when the note of the closing tab was never written', async () => {
			vi.spyOn(local, 'prepareSend').mockReturnValue(neverStored());
			void service.saveProgress('follow-1', 'book-1', 6);
			window.dispatchEvent(new Event('pagehide'));
			http.match({ method: 'POST', url: API });
			await settled();
			(local.prepareSend as Mock).mockReset();
			await readOffline(30);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(6, T1));

			await expectResent(30, T1);
		});

		it('should know its own save in the login upload', async () => {
			await saveWithoutAnswer(6);
			await readOffline(30);

			const uploaded = service.syncLocalHistoryToServer();
			(await request('POST', `${API}/sync`)).flush({
				data: {
					synced: [],
					results: [
						{
							index: 0,
							status: 'conflict',
							progress: serverRow(6, T1),
						},
					],
					cursor: null,
				},
			});
			await uploaded;
			wentOnline$.next();

			await expectResent(30, T1);
		});

		it('should not lose that the chapter was completed on the page whose answer was lost', async () => {
			await saveWithoutAnswer(9);
			await saveWithoutAnswer(9, true);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(9, T1));

			const resent = await request('POST', API);
			expect(resent.request.body.completed).toBe(true);
			resent.flush({ data: serverRow(9, T2) });
			await settled();
		});

		it('should follow another device at the page this browser saved, once that save was answered', async () => {
			await saveAndSync(6, T1);
			await readOffline(30);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(6, T2));
			await settled();

			http.expectNone(API);
			expect(await storedPage()).toBe(6);
		});

		it('should follow another device at a page read here offline, which was never sent', async () => {
			await saveWithoutAnswer(6);
			await readOffline(8, 30);

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(8, T2));
			await settled();

			http.expectNone(API);
			expect(await storedPage()).toBe(8);
		});

		it('should not send an older page again over the one the closing tab sent', async () => {
			const first = save(5);
			const sentFirst = await request('POST', API);
			await service.saveProgress('follow-1', 'book-1', 6);
			window.dispatchEvent(new Event('pagehide'));
			(await request('POST', API)).flush({ data: serverRow(6, T1) });
			await settled();
			await service.saveProgress('follow-1', 'book-1', 7);
			window.dispatchEvent(new Event('pagehide'));
			(await request('POST', API)).flush({ data: serverRow(7, T2) });
			await settled();

			refuse(sentFirst, serverRow(6, T1));
			await first;
			await settled();

			http.expectNone(API);
			expect(await storedPage()).toBe(7);
			expect(local.getKnownStamp('follow-1')).toEqual(new Date(T2));
		});

		it('should open at the page read offline over a save of this browser whose answer was lost', async () => {
			await saveWithoutAnswer(6);
			await readOffline(30);

			expect(await openWithServerAt(6, T1)).toBe(30);
		});

		it('should follow a deletion when it opens, even of the page this browser sent', async () => {
			await saveWithoutAnswer(6);

			const opened = service.getProgress('follow-1');
			(await request('GET', `${API}/chapter/follow-1`)).flush({
				data: { ...serverRow(6, T1), deleted: true },
			});

			expect(await opened).toBeUndefined();
		});

		it('should not go back to the version of a conflict that arrives after a newer save', async () => {
			await saveAndSync(6, T2);
			await local.saveProgress('follow-1', 'book-1', 7);

			await local.storeStamp('follow-1', new Date(T1), 6);

			expect(local.getKnownStamp('follow-1')).toEqual(new Date(T2));
			expect(
				(await local.getProgress('follow-1'))?.unansweredPages,
			).toEqual([7]);
		});

		describe('in any order of opening, startup send and page turn', () => {
			type State = 'never sent' | 'sent' | 'accepted';
			type Order = 'opening first' | 'send first' | 'opening fails';
			type Sender = 'page' | 'worker';
			type Sent = {
				request: {
					method: string;
					body: {
						pageIndex: number;
						baseUpdatedAt?: Date | string;
					};
				};
				flush: (
					body: {
						data: ServerProgress | null;
					} | null,
					options?: {
						status: number;
						statusText: string;
					},
				) => void;
				error: (event: ProgressEvent) => void;
			};
			let sentByWorker: Sent[];
			let runWorker: () => void;
			let server: ServerProgress;
			let clock: number;

			beforeEach(async () => {
				sentByWorker = [];
				let onSync!: (event: unknown) => void;
				const source = await (await fetch('/custom-sw.js')).text();
				new Function('self', 'importScripts', 'fetch', source)(
					{
						addEventListener: (
							_type: string,
							listener: typeof onSync,
						) => {
							onSync = listener;
						},
						clients: { matchAll: async () => [] },
					},
					() => {},
					(
						_url: string,
						{
							body,
						}: {
							body: string;
						},
					) =>
						new Promise((resolve, reject) => {
							sentByWorker.push({
								request: {
									method: 'POST',
									body: JSON.parse(body),
								},
								flush: (
									answered,
									{ status } = {
										status: 200,
										statusText: '',
									},
								) =>
									resolve(
										new Response(JSON.stringify(answered), {
											status,
										}),
									),
								error: () => reject(new TypeError('lost')),
							});
						}),
				);
				runWorker = () =>
					onSync({
						tag: 'sync-reading-progress',
						waitUntil: (work: Promise<void>) =>
							work.catch(() => {}),
					});
			});

			/** Envia o que está pendente, pela página ou pelo Service Worker. */
			const send = (sender: Sender) =>
				sender === 'page' ? wentOnline$.next() : runWorker();
			const nextSentBy = async (sender: Sender): Promise<Sent> => {
				if (sender === 'page') return request('POST', API);
				for (let attempt = 0; attempt < 1000; attempt++) {
					const sent = sentByWorker.shift();
					if (sent) return sent;
					await new Promise((resolve) => setTimeout(resolve, 5));
				}
				throw new Error('The worker sent nothing');
			};

			const write = (pageIndex: number) => {
				clock += 60000;
				server = serverRow(pageIndex, new Date(clock).toISOString());
			};
			const answer = (sent: Sent) => {
				if (sent.request.method === 'GET') {
					sent.flush({ data: server });
					return;
				}
				const { baseUpdatedAt, pageIndex } = sent.request.body;
				if (
					new Date(baseUpdatedAt ?? 0).getTime() !==
					new Date(server.updatedAt).getTime()
				) {
					sent.flush(
						{ data: server },
						{ status: 409, statusText: 'Conflict' },
					);
					return;
				}
				if (pageIndex !== server.pageIndex) write(pageIndex);
				sent.flush({ data: server });
			};
			const isAllSent = async () =>
				(await local.getUnsentProgress('user-follow')).length === 0;
			/**
			 * Responde aos envios até que tudo esteja enviado e `work` termine: um
			 * envio pode demorar a sair, e sem resposta prende a trava do capítulo.
			 */
			const answerAll = async (
				work?: Promise<unknown>,
				isPageLeftUnsent = false,
			) => {
				let isWorking = !!work;
				const finish = () => {
					isWorking = false;
				};
				work?.then(finish, finish);
				const limit = performance.now() + 5000;
				for (
					let quiet = 0;
					quiet < 3 ||
					isWorking ||
					!(isPageLeftUnsent || (await isAllSent()));
					quiet++
				) {
					if (performance.now() > limit) return;
					await new Promise((resolve) => setTimeout(resolve, 10));
					for (const sent of [
						...http.match(() => true),
						...sentByWorker.splice(0),
					]) {
						answer(sent);
						quiet = 0;
					}
				}
			};
			const leaveAt9 = async (state: State) => {
				clock = Date.parse(T1);
				server = serverRow(3, T1);
				await saveAndSync(3, T1);
				if (state === 'never sent') {
					await readOffline(9);
					return;
				}
				await saveWithoutAnswer(9);
				if (state === 'accepted') write(9);
			};
			/** Devolve a página em que o capítulo abriu. */
			const openAndTurn = async (
				order: Order,
				isTurnedFirst: boolean,
				sender: Sender,
			) => {
				local.setCurrentUser(null);
				local.setCurrentUser('user-follow');
				let opened: Promise<
					| {
							pageIndex: number;
					  }
					| undefined
				>;
				let upload: Sent | undefined;
				if (order === 'send first') {
					send(sender);
					await answerAll();
					opened = service.getProgress('follow-1');
					await answerAll(opened);
				} else {
					opened = service.getProgress('follow-1');
					const opening = await request(
						'GET',
						`${API}/chapter/follow-1`,
					);
					send(sender);
					upload = await nextSentBy(sender);
					if (order === 'opening first') answer(opening);
					else {
						opening.flush(null, {
							status: 503,
							statusText: 'Unavailable',
						});
					}
				}
				const page = (await opened)?.pageIndex ?? 0;
				if (upload && !isTurnedFirst) {
					answer(upload);
					await answerAll();
				}
				const turned = save(page + 1);
				await new Promise((resolve) => setTimeout(resolve, 20));
				if (upload && isTurnedFirst) answer(upload);
				await answerAll(turned);
				await turned;
				return page;
			};

			for (const sender of ['page', 'worker'] as const) {
				for (const state of [
					'never sent',
					'sent',
					'accepted',
				] as const) {
					for (const other of [undefined, 15, 9, 2]) {
						for (const order of [
							'opening first',
							'send first',
							'opening fails',
						] as const) {
							for (const isTurnedFirst of order === 'send first'
								? [false]
								: [false, true]) {
								const isLoaded = order !== 'opening fails';
								const page = isLoaded ? (other ?? 9) : 9;
								// Sem a posição do servidor, só vale passar dela.
								const isKept =
									isLoaded ||
									!other ||
									other === 9 ||
									(other < 9 && !isTurnedFirst);
								const expected = isKept ? page + 1 : other;
								it(`should have ${expected} after 9 was ${state}, another device ${other ? `read ${other}` : 'read nothing'}, ${order}, page turned ${isTurnedFirst ? 'before' : 'after'} the answer to the ${sender}`, async () => {
									await leaveAt9(state);
									if (other) write(other);

									expect(
										await openAndTurn(
											order,
											isTurnedFirst,
											sender,
										),
									).toBe(page);

									expect(server.pageIndex).toBe(expected);
									expect(await storedPage()).toBe(expected);
									expect(
										await local.getUnsentProgress(
											'user-follow',
										),
									).toEqual([]);
								});
							}
						}
					}
				}
			}

			for (const sender of ['page', 'worker'] as const) {
				for (const isMigratedByOtherTab of [false, true]) {
					for (const isTurnedMeanwhile of [false, true]) {
						it(`should keep page 50 of the account after a guest read 2 and logged in${isMigratedByOtherTab ? ' in another tab that migrated first' : ''}, sent by the ${sender}${isTurnedMeanwhile ? ', page turned meanwhile' : ''}`, async () => {
							clock = Date.parse(T1);
							server = serverRow(50, T1);
							if (isMigratedByOtherTab) {
								await local.saveProgress(
									'follow-1',
									'book-1',
									2,
									'user-follow',
								);
								local.setCurrentUser(null);
								local.setCurrentUser('user-follow');
							} else await migrate(2);
							await saveWithoutAnswer(3);

							send(sender);
							const sent = await nextSentBy(sender);
							if (isTurnedMeanwhile) {
								await service.saveProgress(
									'follow-1',
									'book-1',
									4,
								);
							}
							answer(sent);
							await answerAll(undefined, isTurnedMeanwhile);
							const next = save(5);
							await answerAll(next);
							await next;

							expect(server.pageIndex).toBe(50);
							expect(await storedPage()).toBe(50);
						});
					}
				}
			}

			const turns = [
				{ name: '10', isHiddenAt10: false, last: 10 },
				{ name: '10 and 11', isHiddenAt10: false, last: 11 },
				{ name: '10, hidden, 11', isHiddenAt10: true, last: 11 },
			];
			for (const sender of ['page', 'worker'] as const) {
				for (const laterSender of ['page', 'worker'] as const) {
					for (const { name, isHiddenAt10, last } of turns) {
						for (const isAnswered of [true, false]) {
							for (const leaving of [
								'reload or navigation',
								'close',
							]) {
								it(`should keep 30 read offline after the ${sender} sent 9 ${isAnswered ? 'with' : 'without'} an answer, turning to ${name} meanwhile, then ${leaving}, sent later by the ${laterSender}`, async () => {
									clock = Date.parse(T1);
									server = serverRow(3, T1);
									await saveAndSync(3, T1);
									let first: Promise<void> | undefined;
									if (sender === 'page') first = save(9);
									else {
										await saveWithoutAnswer(9);
										runWorker();
									}
									const sent9 = await nextSentBy(sender);

									await service.saveProgress(
										'follow-1',
										'book-1',
										10,
									);
									let sent10: Sent[] = [];
									if (isHiddenAt10) {
										window.dispatchEvent(
											new Event('pagehide'),
										);
										sent10 = http.match({
											method: 'POST',
											url: API,
										});
									}
									if (last === 11) {
										await service.saveProgress(
											'follow-1',
											'book-1',
											11,
										);
									}
									if (isAnswered) answer(sent9);
									else {
										write(9);
										sent9.error(new ProgressEvent('lost'));
									}
									await first;
									await settled();
									for (const sent of sent10) answer(sent);
									await settled();

									// Fora do fechamento, o que a página grava ao sair se perde.
									const prepareSend = vi
										.spyOn(local, 'prepareSend')
										.mockReturnValue(undefined as never);
									if (leaving === 'close')
										prepareSend.mockReset();
									else
										prepareSend.mockReturnValue(
											neverStored(),
										);
									window.dispatchEvent(new Event('pagehide'));
									const [left] = http.match({
										method: 'POST',
										url: API,
									});
									expect(left.request.body.pageIndex).toBe(
										last,
									);
									if (
										new Date(
											left.request.body.baseUpdatedAt,
										).getTime() ===
										new Date(server.updatedAt).getTime()
									) {
										write(last);
									}
									await settled();
									prepareSend.mockReset();
									local.setCurrentUser(null);
									local.setCurrentUser('user-follow');

									await readOffline(30);
									send(laterSender);
									await answerAll();
									await settled();

									expect(server.pageIndex).toBe(30);
									expect(await storedPage()).toBe(30);
								});
							}
						}
					}
				}
			}

			for (const turns of [[11], [9, 11]]) {
				it(`should note the page sent on leaving although an answer that changed nothing arrives after turning to ${turns.join(' and ')}`, async () => {
					clock = Date.parse(T1);
					server = serverRow(9, T1);
					await saveAndSync(9, T1);
					await service.saveProgress('follow-1', 'book-1', 10);
					const back = save(9);
					const sent9 = await request('POST', API);
					await service.saveProgress('follow-1', 'book-1', 10);
					window.dispatchEvent(new Event('pagehide'));
					http.match({ method: 'POST', url: API });
					for (const page of turns)
						await service.saveProgress('follow-1', 'book-1', page);
					answer(sent9);
					await back;
					write(10);

					await readOffline(30);
					wentOnline$.next();
					await answerAll();

					expect(server.pageIndex).toBe(30);
				});
			}

			it('should note the pages of a chapter first read without the server, once it opens with it', async () => {
				await failToOpen();
				await readOffline(1);
				const opened = service.getProgress('follow-1');
				(await request('GET', `${API}/chapter/follow-1`)).flush({
					data: null,
				});
				await opened;

				await service.saveProgress('follow-1', 'book-1', 2);

				// Com a posição conhecida, esta página sai assim que a aba fecha.
				expect(
					(await local.getProgress('follow-1'))?.unansweredPages,
				).toEqual([2]);
			});

			it('should not send on leaving a page that was not noted, because it could not be recognized later', async () => {
				isOffline = true;
				await service.saveProgress('follow-1', 'book-1', 10);
				isOffline = false;
				vi.spyOn(local, 'prepareSend').mockReturnValue(neverStored());

				window.dispatchEvent(new Event('pagehide'));
				await settled();

				http.expectNone(API);
				expect(await local.getUnsentProgress('user-follow')).toEqual([
					expect.objectContaining({ pageIndex: 10 }),
				]);
			});

			it('should note the page on screen when an answer makes the position known', async () => {
				await failToOpen();
				const first = save(1);
				const sent = await request('POST', API);
				await service.saveProgress('follow-1', 'book-1', 2);
				sent.flush({ data: serverRow(1, T1) });
				await first;

				expect(
					(await local.getProgress('follow-1'))?.unansweredPages,
				).toEqual([2]);
			});
		});

		describe('when the server position was not loaded', () => {
			it('should follow the server instead of the pages from the top, until the reader reaches its page', async () => {
				expect(await failToOpen()).toBeUndefined();
				const saved = save(1);
				refuse(await request('POST', API), serverRow(50, T1));
				await saved;
				http.expectNone(API);
				expect(await storedPage()).toBe(50);

				await save(2);
				http.expectNone(API);
				expect(await storedPage()).toBe(50);

				for (const [page, date] of [
					[50, T2],
					[49, T3],
				] as const) {
					await saveAndSync(page, date);
					expect(await storedPage()).toBe(page);
				}
			});

			it('should open at the server position the next time, over pages from the top that were not sent', async () => {
				await failToOpen();
				await saveWithoutAnswer(1);

				expect(await openWithServerAt(50, T1)).toBe(50);
			});

			it('should do the same when the answer arrives after the chapter opened', async () => {
				const sync = TestBed.inject(ReadingProgressSyncService);
				(
					sync as unknown as {
						OPENING_WAIT_MS: number;
					}
				).OPENING_WAIT_MS = 10;
				const opened = service.getProgress('follow-1');
				const late = await request('GET', `${API}/chapter/follow-1`);
				expect(await opened).toBeUndefined();
				late.flush({ data: serverRow(50, T1) });
				await settled();

				await save(1);

				http.expectNone(API);
				expect(await storedPage()).toBe(50);
			});

			it('should not save over the server row another tab stored after this one opened', async () => {
				expect(await failToOpen()).toBeUndefined();
				await storeRowOfTheOldSite(
					'follow-1',
					'user-follow',
					50,
					new Date(T1),
				);

				await save(1);

				http.expectNone(API);
				expect(await storedPage()).toBe(50);
			});

			it('should not take the page of another tab, sent by this one, for the page on screen', async () => {
				await failToOpen();
				await storeRowOfTheOldSite('follow-1', 'user-follow', 50);
				wentOnline$.next();
				(await request('POST', API)).flush({ data: serverRow(50, T1) });
				await settled();

				await save(3);

				http.expectNone(API);
				expect(await storedPage()).toBe(50);
			});

			it('should save going back from the page it opened at without the server', async () => {
				await saveAndSync(20, T1);
				expect(await failToOpen()).toBe(20);

				await saveAndSync(19, T2);

				expect(await storedPage()).toBe(19);
			});

			it('should send the page on screen again after a conflict, once the chapter opened with a server that had nothing', async () => {
				await failToOpen();
				await readOffline(2);
				const opened = service.getProgress('follow-1');
				(await request('GET', `${API}/chapter/follow-1`)).flush({
					data: null,
				});
				expect((await opened)?.pageIndex).toBe(2);

				const saved = save(3);
				refuse(await request('POST', API), serverRow(50, T1));

				await expectResent(3, T1);
				await saved;
			});

			it('should save every page of a chapter the server does not have', async () => {
				await failToOpen();

				await saveAndSync(1, T1);
				await saveAndSync(0, T2);

				expect(await storedPage()).toBe(0);
			});
		});

		describe('after reading as a guest', () => {
			it('should open at the page of the account before the upload settles', async () => {
				await migrate(2);

				expect(await openWithServerAt(50, T1)).toBe(50);
			});

			it('should open at the page of the account although the server refused the upload', async () => {
				await migrate(2);
				wentOnline$.next();
				(await request('POST', API)).flush(null, {
					status: 403,
					statusText: 'Forbidden',
				});
				await settled();

				expect(await openWithServerAt(50, T1)).toBe(50);
			});

			it('should not replace the page of the account when the reader goes on', async () => {
				await migrate(2);
				expect(await failToOpen()).toBe(2);

				const saved = save(3);
				refuse(await request('POST', API), serverRow(50, T1));
				await saved;
				await save(4);

				http.expectNone(API);
				expect(await storedPage()).toBe(50);
			});

			it('should not replace the page of the account when the login happens with the chapter open', async () => {
				await migrate(2);
				wentOnline$.next();
				refuse(await request('POST', API), serverRow(50, T1));
				await settled();

				await save(3);

				http.expectNone(API);
				expect(await storedPage()).toBe(50);
			});

			for (const isMigratedByOtherTab of [false, true]) {
				it(`should not replace the row of the account in this browser when the login happens in another tab${isMigratedByOtherTab ? ' that migrated first' : ''}`, async () => {
					await saveAndSync(50, T1);
					local.setCurrentUser(null);
					await local.saveProgress('follow-1', 'book-1', 2);
					if (isMigratedByOtherTab) {
						await local.deleteProgress('follow-1', 'guest');
					}
					local.setCurrentUser('user-follow');
					await local.migrateGuestProgressToUser('user-follow');

					await save(3);
					void service.saveProgress('follow-1', 'book-1', 4);
					window.dispatchEvent(new Event('pagehide'));
					await settled();

					http.expectNone(API);
					expect(await storedPage()).toBe(50);
				});
			}

			it('should keep the page turned while a chapter new to the account was being sent', async () => {
				await migrate(2);
				wentOnline$.next();
				const sent = await request('POST', API);
				await local.saveProgress('follow-1', 'book-1', 3);
				sent.flush({ data: serverRow(2, T1) });
				await settled();

				expect(await storedPage()).toBe(3);
			});
		});
	});

	describe('without local storage', () => {
		type Internals = {
			dbName: string;
			dbPromise: Promise<IDBDatabase>;
			initDB: () => Promise<IDBDatabase>;
		};
		const readOnline = async () => {
			expect(await openWithServerAt(9, T1)).toBe(9);
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				10,
			);
			const sent = await request('POST', API);
			expect(sent.request.body.pageIndex).toBe(10);
			expect(sent.request.body.baseUpdatedAt).toEqual(new Date(T1));
			sent.flush({ data: serverRow(10, T2) });
			await saved;
		};

		it('should read online when the browser has no IndexedDB', async () => {
			const internals = local as unknown as Internals;
			await internals.dbPromise;
			const working = internals.dbPromise;
			vi.spyOn(indexedDB, 'open').mockImplementation(() => {
				throw new Error('denied');
			});
			internals.dbPromise = internals.initDB();

			await readOnline();

			internals.dbPromise = working;
			(indexedDB.open as Mock).mockReset();
		});

		it('should not replace the server page without IndexedDB, when the opening failed', async () => {
			const internals = local as unknown as Internals;
			await internals.dbPromise;
			const working = internals.dbPromise;
			vi.spyOn(indexedDB, 'open').mockImplementation(() => {
				throw new Error('denied');
			});
			internals.dbPromise = internals.initDB();

			const opened = service.getProgress('follow-1');
			(await request('GET', `${API}/chapter/follow-1`)).flush(null, {
				status: 503,
				statusText: 'Unavailable',
			});
			await opened;
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				1,
			);
			refuse(await request('POST', API), serverRow(50, T1));
			await saved;
			await service.saveProgressImmediate('follow-1', 'book-1', 2);
			http.expectNone(API);

			internals.dbPromise = working;
			(indexedDB.open as Mock).mockReset();
		});

		it('should read online while a tab of the old site holds the database, and store again once it closes', async () => {
			const internals = local as unknown as Internals;
			await internals.dbPromise;
			const working = internals.dbPromise;
			internals.dbName = 'gatuno_db_held';
			const oldTab = await new Promise<IDBDatabase>((resolve) => {
				const opening = indexedDB.open('gatuno_db_held', 4);
				opening.onsuccess = () => resolve(opening.result);
			});
			internals.dbPromise = internals.initDB();

			await readOnline();

			oldTab.close();
			await new Promise((resolve) => setTimeout(resolve, 100));
			await local.saveProgress('follow-1', 'book-1', 11);
			expect((await local.getProgress('follow-1'))?.pageIndex).toBe(11);

			(await internals.dbPromise).close();
			indexedDB.deleteDatabase('gatuno_db_held');
			internals.dbName = 'gatuno_db';
			internals.dbPromise = working;
		});
	});

	describe('live messages', () => {
		const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
		const at = (date: string) => date as unknown as Date;

		it('should store the row read on another device', async () => {
			await saveAndSync(3, T1);

			progressSynced$.next(serverRow(9, T2));
			await settle();

			expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
			expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T2));
		});

		it('should not bring back a deleted row with a message sent before the deletion', async () => {
			await saveAndSync(3, T1);
			progressDeleted$.next({ chapterId: 'follow-1', updatedAt: at(T2) });
			await settle();

			progressSynced$.next(serverRow(3, T1));
			await settle();

			expect(await local.getProgress('follow-1')).toBeUndefined();
		});

		it('should ignore a message older than what is stored', async () => {
			await saveAndSync(9, T2);

			progressSynced$.next(serverRow(3, T1));
			await settle();

			expect((await local.getProgress('follow-1'))?.pageIndex).toBe(9);
			expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T2));
		});

		it('should keep an unsent page and still let its save meet the conflict', async () => {
			await saveAndSync(3, T1);
			await local.saveProgress('follow-1', 'book-1', 4);

			progressSynced$.next(serverRow(9, T2));
			await settle();

			expect((await local.getProgress('follow-1'))?.pageIndex).toBe(4);
			expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T1));
		});

		it('should remove deleted progress and keep its version for the next save', async () => {
			await saveAndSync(3, T1);

			progressDeleted$.next({ chapterId: 'follow-1', updatedAt: at(T2) });
			await settle();

			expect(await local.getProgress('follow-1')).toBeUndefined();
			expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T2));
		});

		it('should store a message under the account it came for, even if its turn comes after a change', async () => {
			progressSynced$.next(serverRow(3, T1));
			progressSynced$.next(serverRow(9, T2));
			local.setCurrentUser('user-other');
			await settle();

			expect(await local.getProgress('follow-1')).toBeUndefined();
			expect(
				(await local.getProgress('follow-1', 'user-follow'))?.pageIndex,
			).toBe(9);
		});

		it('should remove the progress of a deleted book only', async () => {
			await saveAndSync(3, T1);
			await local.storeServerProgress({
				...serverRow(1, T1),
				chapterId: 'follow-2',
				bookId: 'book-2',
			});

			bookProgressDeleted$.next({ bookId: 'book-1', updatedAt: at(T2) });
			await settle();

			expect(await local.getProgress('follow-1')).toBeUndefined();
			expect(await local.getKnownStamp('follow-1')).toEqual(new Date(T2));
			expect(await local.getProgress('follow-2')).toBeDefined();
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
			for (let attempt = 0; attempt < 1000; attempt++) {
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
				expect.objectContaining({ pageIndex: 9, completed: true }),
			);
			retried.flush({ data: serverRow(9, T1) });
			await untilSent('follow-1');

			expect(await local.getSyncQueue()).toEqual([]);
		});

		it('should give way to the server when a queued page meets a conflict', async () => {
			await queueCompletedChapter();

			wentOnline$.next();
			refuse(await request('POST', API), serverRow(4, T2));
			await untilSent('follow-1');

			http.expectNone(API);
			expect((await local.getProgress('follow-1'))?.pageIndex).toBe(4);
			expect(await local.getSyncQueue()).toEqual([]);
		});

		it('should not send again a page whose save was still travelling', async () => {
			const saved = service.saveProgressImmediate(
				'follow-1',
				'book-1',
				5,
			);
			const sent = await request('POST', API);
			wentOnline$.next();
			await new Promise((resolve) => setTimeout(resolve, 50));

			sent.flush({ data: serverRow(5, T1) });
			await saved;
			await new Promise((resolve) => setTimeout(resolve, 50));

			http.expectNone(API);
			expect((await local.getProgress('follow-1'))?.syncedAt).toEqual(
				new Date(T1),
			);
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

		for (const status of [400, 403, 422]) {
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
				expect.objectContaining({ pageIndex: 9, completed: true }),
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
				timestamp: now + 3600000,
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
				expect.objectContaining({ pageIndex: 8 }),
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
				expect.objectContaining({ pageIndex: 4, completed: true }),
			);
			sent.flush({ data: serverRow(4, T1) });
			await untilSent('follow-1');
		});
	});
});
