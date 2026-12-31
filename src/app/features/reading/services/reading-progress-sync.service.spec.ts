import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { BackgroundSyncRegistrationService } from '@core/services/realtime/background-sync-registration.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { WINDOW } from '@core/tokens/window.token';
import { BehaviorSubject, EMPTY, Subject } from 'rxjs';
import type { MockedObject } from 'vitest';
import {
	ReadingProgress,
	ReadingProgressService,
} from './reading-progress.service';
import { ReadingProgressSyncService } from './reading-progress-sync.service';

describe('ReadingProgressSyncService', () => {
	let service: ReadingProgressSyncService;
	let httpMock: HttpTestingController;
	let _userTokenServiceSpy: MockedObject<UserTokenService>;
	let localProgressServiceSpy: MockedObject<ReadingProgressService>;
	let _networkStatusServiceSpy: MockedObject<NetworkStatusService>;
	let backgroundSyncServiceSpy: MockedObject<BackgroundSyncRegistrationService>;
	let mqttServiceSpy: MockedObject<MqttService>;

	const mockEnv = {
		apiURL: 'http://localhost:3000',
		apiURLServer: 'http://localhost:3000',
	};

	const mockWindow = {
		location: {
			origin: 'http://localhost:4200',
		},
	};

	beforeEach(() => {
		const userTokenSpy = {
			accessToken: 'mock-token',
			csrfToken: 'mock-csrf',
			hasValidAccessToken: true,
			hasValidRefreshToken: false,
			userIdSignal: () => 'u1',
		};
		const localProgressSpy = {
			saveProgress: vi
				.fn()
				.mockName('ReadingProgressService.saveProgress'),
			getProgress: vi.fn().mockName('ReadingProgressService.getProgress'),
			storeServerProgress: vi
				.fn()
				.mockName('ReadingProgressService.storeServerProgress'),
			markRefused: vi.fn().mockName('ReadingProgressService.markRefused'),
			isGuestUser: vi.fn().mockName('ReadingProgressService.isGuestUser'),
			getKnownStamp: vi
				.fn()
				.mockName('ReadingProgressService.getKnownStamp'),
			prepareSend: vi.fn().mockName('ReadingProgressService.prepareSend'),
			setOpening: vi.fn().mockName('ReadingProgressService.setOpening'),
			canSendOnLeaving: vi
				.fn()
				.mockName('ReadingProgressService.canSendOnLeaving'),
			dropProgress: vi
				.fn()
				.mockName('ReadingProgressService.dropProgress'),
			enqueueSync: vi.fn().mockName('ReadingProgressService.enqueueSync'),
			getUnsentProgress: vi
				.fn()
				.mockName('ReadingProgressService.getUnsentProgress'),
			getCurrentUserId: vi
				.fn()
				.mockName('ReadingProgressService.getCurrentUserId'),
			enqueuePendingReadMark: vi
				.fn()
				.mockName('ReadingProgressService.enqueuePendingReadMark'),
			getPendingReadMarks: vi
				.fn()
				.mockName('ReadingProgressService.getPendingReadMarks'),
			removePendingReadMarks: vi
				.fn()
				.mockName('ReadingProgressService.removePendingReadMarks'),
		};
		localProgressSpy.canSendOnLeaving.mockReturnValue(true);
		localProgressSpy.prepareSend.mockResolvedValue({
			unansweredPages: [],
			isPositionKnown: true,
		});
		localProgressSpy.getUnsentProgress.mockResolvedValue([]);
		localProgressSpy.enqueuePendingReadMark.mockResolvedValue(undefined);
		localProgressSpy.getPendingReadMarks.mockResolvedValue([]);
		localProgressSpy.removePendingReadMarks.mockResolvedValue(undefined);
		const networkStatusSpy = {
			isOffline: vi.fn().mockName('NetworkStatusService.isOffline'),
			wentOffline$: new Subject<void>(),
			wentOnline$: new Subject<void>(),
		};
		networkStatusSpy.isOffline.mockReturnValue(false);
		const backgroundSyncSpy = {
			register: vi
				.fn()
				.mockName('BackgroundSyncRegistrationService.register'),
			onSync: vi
				.fn()
				.mockName('BackgroundSyncRegistrationService.onSync'),
		};
		backgroundSyncSpy.register.mockResolvedValue(undefined);

		const connectedSubject = new BehaviorSubject<boolean>(false);
		const mqttSpy = {
			connect: vi.fn().mockName('MqttService.connect'),
			disconnect: vi.fn().mockName('MqttService.disconnect'),
			isConnected: vi.fn().mockName('MqttService.isConnected'),
			progressSynced$: EMPTY,
			progressDeleted$: EMPTY,
			bookProgressDeleted$: EMPTY,
			connected$: connectedSubject.asObservable(),
		};
		mqttSpy.connect.mockImplementation(() => connectedSubject.next(true));
		mqttSpy.disconnect.mockImplementation(() =>
			connectedSubject.next(false),
		);

		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				ReadingProgressSyncService,
				{ provide: UserTokenService, useValue: userTokenSpy },
				{ provide: ReadingProgressService, useValue: localProgressSpy },
				{ provide: NetworkStatusService, useValue: networkStatusSpy },
				{
					provide: BackgroundSyncRegistrationService,
					useValue: backgroundSyncSpy,
				},
				{ provide: MqttService, useValue: mqttSpy },
				{ provide: ENVIRONMENT, useValue: mockEnv },
				{ provide: WINDOW, useValue: mockWindow },
			],
		});

		service = TestBed.inject(ReadingProgressSyncService);
		httpMock = TestBed.inject(HttpTestingController);
		_userTokenServiceSpy = TestBed.inject(
			UserTokenService,
		) as MockedObject<UserTokenService>;
		localProgressServiceSpy = TestBed.inject(
			ReadingProgressService,
		) as MockedObject<ReadingProgressService>;
		localProgressServiceSpy.getCurrentUserId.mockReturnValue('u1');
		_networkStatusServiceSpy = TestBed.inject(
			NetworkStatusService,
		) as MockedObject<NetworkStatusService>;
		backgroundSyncServiceSpy = TestBed.inject(
			BackgroundSyncRegistrationService,
		) as MockedObject<BackgroundSyncRegistrationService>;
		mqttServiceSpy = TestBed.inject(
			MqttService,
		) as MockedObject<MqttService>;
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	it('should initialize with DISCONNECTED state', () => {
		expect(service.syncStatus().connected).toBe(false);
	});

	it('should connect when connect() is called', () => {
		service.connect();
		expect(mqttServiceSpy.connect).toHaveBeenCalled();
		expect(service.syncStatus().connected).toBe(true);
	});

	it('should send in the same task when the page is leaving, with a request that outlives it', () => {
		const lastVersion = new Date('2026-01-01');
		localProgressServiceSpy.getKnownStamp.mockReturnValue(lastVersion);
		const progressData = {
			chapterId: 'c1',
			bookId: 'b1',
			pageIndex: 5,
			timestamp: Date.now(),
		};

		service.saveProgress(progressData, true);

		const req = httpMock.expectOne('users/me/reading-progress');
		expect(req.request.method).toBe('POST');
		expect(req.request.keepalive).toBe(true);
		expect(req.request.body.baseUpdatedAt).toBe(lastVersion);
		req.flush({ data: progressData });
	});

	it('should register background sync when HTTP fails', async () => {
		vi.useFakeTimers();
		const progressData = {
			chapterId: 'c2',
			bookId: 'b1',
			pageIndex: 10,
			timestamp: Date.now(),
		};

		service.saveProgress(progressData, true);

		const req = httpMock.expectOne('users/me/reading-progress');
		req.error(new ProgressEvent('Network error'));
		await vi.advanceTimersByTimeAsync(0);

		expect(localProgressServiceSpy.enqueueSync).toHaveBeenCalledWith({
			...progressData,
			userId: 'u1',
			accessToken: 'mock-token',
			csrfToken: 'mock-csrf',
			url: 'http://localhost:3000/users/me/reading-progress',
		});
		expect(backgroundSyncServiceSpy.register).toHaveBeenCalledWith(
			'sync-reading-progress',
		);
	});

	it('should not queue the token of another account with a page of the one that read it', async () => {
		vi.useFakeTimers();
		service.saveProgress(
			{ chapterId: 'c1', bookId: 'b1', pageIndex: 1 },
			true,
		);
		Object.assign(_userTokenServiceSpy, {
			accessToken: 'token-u2',
			userIdSignal: () => 'u2',
		});

		httpMock
			.expectOne('users/me/reading-progress')
			.error(new ProgressEvent('Network error'));
		await vi.advanceTimersByTimeAsync(0);

		const [item] = vi.mocked(localProgressServiceSpy.enqueueSync).mock
			.lastCall!;
		expect(item.userId).toBe('u1');
		expect(item.accessToken).toBeUndefined();
		expect(item.csrfToken).toBeUndefined();
	});

	it('should not queue a page the server refuses', async () => {
		vi.useFakeTimers();
		service.saveProgress(
			{ chapterId: 'c1', bookId: 'b1', pageIndex: 1 },
			true,
		);
		httpMock
			.expectOne('users/me/reading-progress')
			.flush(null, { status: 400, statusText: 'Bad Request' });
		await vi.advanceTimersByTimeAsync(0);

		expect(localProgressServiceSpy.enqueueSync).not.toHaveBeenCalled();
		expect(service.syncStatus().pendingChanges).toBe(0);
	});

	it('should log when Background Sync cannot be registered', async () => {
		vi.useFakeTimers();
		const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
		backgroundSyncServiceSpy.register.mockRejectedValue(
			new Error('Permission denied'),
		);
		service.saveProgress(
			{ chapterId: 'c1', bookId: 'b1', pageIndex: 1 },
			true,
		);
		httpMock
			.expectOne('users/me/reading-progress')
			.error(new ProgressEvent('Network error'));
		await vi.advanceTimersByTimeAsync(0);

		expect(JSON.stringify(vi.mocked(log).mock.calls)).toContain(
			'Permission denied',
		);
	});

	it('should not queue a page that failed after a newer one was sent', async () => {
		vi.useFakeTimers();
		const save = (pageIndex: number) =>
			service.saveProgress(
				{
					chapterId: 'c1',
					bookId: 'b1',
					pageIndex,
					timestamp: pageIndex,
				},
				true,
			);
		save(1);
		save(2);
		const [older, newer] = httpMock.match('users/me/reading-progress');
		newer.flush({ data: { updatedAt: new Date() } });
		await vi.advanceTimersByTimeAsync(0);
		older.error(new ProgressEvent('Network error'));
		await vi.advanceTimersByTimeAsync(0);

		expect(localProgressServiceSpy.enqueueSync).not.toHaveBeenCalled();
	});

	it('should return local progress in getProgress', async () => {
		const mockLocalProgress = {
			id: 'u1_c1',
			chapterId: 'c1',
			bookId: 'b1',
			userId: 'u1',
			pageIndex: 5,
			updatedAt: new Date(),
		};
		localProgressServiceSpy.getProgress.mockResolvedValue(
			mockLocalProgress,
		);

		const getProgressPromise = service.getProgress('c1');
		await Promise.resolve();
		const req = httpMock.expectOne('users/me/reading-progress/chapter/c1');
		req.flush({ data: null });

		const result = await getProgressPromise;
		expect(result).toEqual(mockLocalProgress);
	});

	it('should open at the local page when the server takes too long, because nothing is stored meanwhile', async () => {
		vi.useFakeTimers();
		const local = { pageIndex: 5 } as ReadingProgress;
		localProgressServiceSpy.getProgress.mockResolvedValue(local);
		let opened: ReadingProgress | undefined;
		service.getProgress('c1').then((progress) => {
			opened = progress;
		});
		await vi.advanceTimersByTimeAsync(0);
		const stalled = httpMock.expectOne(
			'users/me/reading-progress/chapter/c1',
		);

		await vi.advanceTimersByTimeAsync(4999);
		expect(opened).toBeUndefined();
		await vi.advanceTimersByTimeAsync(1);
		expect(opened).toBe(local);

		// A resposta atrasada ainda vale para a próxima abertura.
		const remote = { chapterId: 'c1', pageIndex: 9 };
		stalled.flush({ data: remote });
		await vi.advanceTimersByTimeAsync(0);
		const [stored] = vi.mocked(localProgressServiceSpy.storeServerProgress)
			.mock.lastCall!;
		expect(stored).toEqual(expect.objectContaining(remote));
	});

	describe('chapter read marking and offline flush', () => {
		it('should POST chapters/:id/read when online and authenticated', async () => {
			vi.useFakeTimers();
			let resolved = false;
			service.markChapterRead('ch-1').then(() => {
				resolved = true;
			});

			const req = httpMock.expectOne('chapters/ch-1/read');
			expect(req.request.method).toBe('POST');
			req.flush({});
			await vi.advanceTimersByTimeAsync(0);

			expect(resolved).toBe(true);
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).not.toHaveBeenCalled();
		});

		it('should enqueue read mark when offline without making HTTP call', async () => {
			_networkStatusServiceSpy.isOffline.mockReturnValue(true);

			await service.markChapterRead('ch-offline');

			httpMock.expectNone('chapters/ch-offline/read');
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).toHaveBeenCalledWith('ch-offline', 'u1');
		});

		it('should enqueue read mark on 5xx or status 0 errors', async () => {
			vi.useFakeTimers();
			service.markChapterRead('ch-500');
			const req500 = httpMock.expectOne('chapters/ch-500/read');
			req500.flush('Server Error', {
				status: 503,
				statusText: 'Service Unavailable',
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).toHaveBeenCalledWith('ch-500', 'u1');

			service.markChapterRead('ch-0');
			const req0 = httpMock.expectOne('chapters/ch-0/read');
			req0.error(new ProgressEvent('Network error'));
			await vi.advanceTimersByTimeAsync(0);
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).toHaveBeenCalledWith('ch-0', 'u1');
		});

		it('should log and drop 4xx errors without enqueueing', async () => {
			vi.useFakeTimers();
			vi.spyOn(console, 'warn').mockReturnValue(undefined);
			service.markChapterRead('ch-404');
			const req = httpMock.expectOne('chapters/ch-404/read');
			req.flush('Not Found', { status: 404, statusText: 'Not Found' });
			await vi.advanceTimersByTimeAsync(0);

			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).not.toHaveBeenCalled();
		});

		it('should enqueue retryable 4xx errors (401, 429) in markChapterRead', async () => {
			vi.useFakeTimers();
			service.markChapterRead('ch-401');
			const req401 = httpMock.expectOne('chapters/ch-401/read');
			req401.flush('Unauthorized', {
				status: 401,
				statusText: 'Unauthorized',
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).toHaveBeenCalledWith('ch-401', 'u1');

			service.markChapterRead('ch-429');
			const req429 = httpMock.expectOne('chapters/ch-429/read');
			req429.flush('Too Many Requests', {
				status: 429,
				statusText: 'Too Many Requests',
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(
				localProgressServiceSpy.enqueuePendingReadMark,
			).toHaveBeenCalledWith('ch-429', 'u1');
		});

		it('should flush pending read marks via batch endpoint and remove succeeded or not-found items', async () => {
			vi.useFakeTimers();
			localProgressServiceSpy.getPendingReadMarks.mockResolvedValue([
				{
					id: 'u1_ch-ok',
					userId: 'u1',
					chapterId: 'ch-ok',
					createdAt: 1,
				},
				{
					id: 'u1_ch-missing',
					userId: 'u1',
					chapterId: 'ch-missing',
					createdAt: 2,
				},
				{
					id: 'u1_ch-retry',
					userId: 'u1',
					chapterId: 'ch-retry',
					createdAt: 3,
				},
			]);

			service.flushPendingReadMarks();
			await vi.advanceTimersByTimeAsync(0);

			const req = httpMock.expectOne('chapters/batch/read');
			expect(req.request.method).toBe('POST');
			expect(req.request.body).toEqual([
				'ch-ok',
				'ch-missing',
				'ch-retry',
			]);
			req.flush([
				{ chapterId: 'ch-ok', success: true },
				{
					chapterId: 'ch-missing',
					success: false,
					error: 'Chapter Not Found',
				},
				{
					chapterId: 'ch-retry',
					success: false,
					error: 'Transient failure',
				},
			]);
			await vi.advanceTimersByTimeAsync(0);

			expect(
				localProgressServiceSpy.removePendingReadMarks,
			).toHaveBeenCalledWith(['ch-ok', 'ch-missing'], 'u1');
		});

		it('should flush pending read marks when wentOnline$ emits', async () => {
			vi.useFakeTimers();
			localProgressServiceSpy.getPendingReadMarks.mockResolvedValue([
				{
					id: 'u1_ch-reconn',
					userId: 'u1',
					chapterId: 'ch-reconn',
					createdAt: 1,
				},
			]);

			(_networkStatusServiceSpy.wentOnline$ as Subject<void>).next();
			await vi.advanceTimersByTimeAsync(0);

			const req = httpMock.expectOne('chapters/batch/read');
			req.flush([{ chapterId: 'ch-reconn', success: true }]);
			await vi.advanceTimersByTimeAsync(0);

			expect(
				localProgressServiceSpy.removePendingReadMarks,
			).toHaveBeenCalledWith(['ch-reconn'], 'u1');
		});

		it('should flush pending read marks on reconnect even when access token expired offline if refresh token exists', async () => {
			vi.useFakeTimers();
			Object.defineProperty(_userTokenServiceSpy, 'hasValidAccessToken', {
				get: () => false,
				configurable: true,
			});
			Object.defineProperty(
				_userTokenServiceSpy,
				'hasValidRefreshToken',
				{
					get: () => true,
					configurable: true,
				},
			);

			localProgressServiceSpy.getPendingReadMarks.mockResolvedValue([
				{
					id: 'u1_ch-expired',
					userId: 'u1',
					chapterId: 'ch-expired',
					createdAt: 1,
				},
			]);

			(_networkStatusServiceSpy.wentOnline$ as Subject<void>).next();
			await vi.advanceTimersByTimeAsync(0);

			expect(
				localProgressServiceSpy.getPendingReadMarks,
			).toHaveBeenCalledWith('u1');
			const req = httpMock.expectOne('chapters/batch/read');
			expect(req.request.body).toEqual(['ch-expired']);
			req.flush([{ chapterId: 'ch-expired', success: true }]);
			await vi.advanceTimersByTimeAsync(0);

			expect(
				localProgressServiceSpy.removePendingReadMarks,
			).toHaveBeenCalledWith(['ch-expired'], 'u1');
		});
	});
});
