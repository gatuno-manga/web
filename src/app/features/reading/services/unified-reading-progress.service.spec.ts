import { PLATFORM_ID, signal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { Subject } from 'rxjs';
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
				syncStatus: signal({ lastSyncAt: null }),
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
