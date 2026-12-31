import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { PLATFORM_ID, signal, WritableSignal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { EMPTY, Subject } from 'rxjs';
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
			'getAllProgress',
			'saveProgress',
			'deleteProgress',
		]);
		localProgressSpy.getAllProgress.and.returnValue(Promise.resolve([]));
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
			'saveProgress',
		]);
		localProgressSpy.saveProgress.and.resolveTo();
		syncServiceSpy = jasmine.createSpyObj(
			'ReadingProgressSyncService',
			['saveProgress', 'flushPendingReadMarks', 'disconnect'],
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

describe('UnifiedReadingProgressService following the server', () => {
	const API = 'users/me/reading-progress';
	const T1 = '2026-01-01T10:00:00.000Z';
	const T2 = '2026-01-01T12:00:00.000Z';
	let service: UnifiedReadingProgressService;
	let local: ReadingProgressService;
	let http: HttpTestingController;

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
		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{
					provide: MqttService,
					useValue: { connected$: EMPTY, progressSynced$: EMPTY },
				},
				{
					provide: NetworkStatusService,
					useValue: { wentOnline$: EMPTY, isOffline: () => false },
				},
				{
					provide: UserTokenService,
					useValue: {
						accessToken: token,
						userIdSignal: signal('user-follow'),
						hasValidAccessToken: true,
						hasValidRefreshToken: true,
					},
				},
			],
		});
		service = TestBed.inject(UnifiedReadingProgressService);
		local = TestBed.inject(ReadingProgressService);
		http = TestBed.inject(HttpTestingController);
		await local.deleteProgress('follow-1');
		await local.deleteProgress('follow-2');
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
});
