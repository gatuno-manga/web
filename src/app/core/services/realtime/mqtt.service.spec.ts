import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WebSocketConnectionState } from '@core/models/websocket-state.model';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { NOTIFICATIONS_ENABLED } from '@core/tokens/notifications-enabled.token';
import { WINDOW } from '@core/tokens/window.token';
import type { IClientOptions, MqttClient } from 'mqtt';
import { Subject } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { MqttService } from './mqtt.service';
import { NetworkStatusService } from './network-status.service';

describe('MqttService', () => {
	let service: MqttService;
	let _httpMock: HttpTestingController;
	let userTokenServiceSpy: MockedObject<UserTokenService>;
	let networkStatusServiceSpy: MockedObject<NetworkStatusService>;
	let notificationServiceSpy: MockedObject<NotificationService>;
	let notificationsEnabledSignal = signal(true);
	const accessToken = signal<string | null>('mock-jwt-token');

	let mockEnv: {
		production?: boolean;
		apiURL: string;
		apiURLServer: string;
		mqttBrokerUrl?: string;
	};

	let mockWindow: {
		location: {
			protocol: string;
			host: string;
			hostname: string;
			origin: string;
		};
	};

	const isOnline = signal(true);
	const offline$ = new Subject<void>();
	const online$ = new Subject<void>();

	const settleLibraryLoad = () => new Promise<void>((r) => setTimeout(r));

	beforeEach(() => {
		isOnline.set(true);
		accessToken.set('mock-jwt-token');
		mockEnv = {
			production: false,
			apiURL: 'http://localhost:3000/api',
			apiURLServer: 'http://localhost:3000/api',
			mqttBrokerUrl: undefined,
		};

		mockWindow = {
			location: {
				protocol: 'http:',
				host: 'localhost:4200',
				hostname: 'localhost',
				origin: 'http://localhost:4200',
			},
		};

		userTokenServiceSpy = {
			userIdSignal: vi.fn().mockName('UserTokenService.userIdSignal'),
			refreshTokens: vi.fn().mockName('UserTokenService.refreshTokens'),
			accessTokenSignal: accessToken,
			hasValidAccessToken: true,
		} as unknown as typeof userTokenServiceSpy;
		Object.defineProperty(userTokenServiceSpy, 'accessToken', {
			get: () => accessToken(),
			configurable: true,
		});
		userTokenServiceSpy.userIdSignal.mockReturnValue('user-123');

		networkStatusServiceSpy = {
			wentOffline$: offline$.asObservable(),
			wentOnline$: online$.asObservable(),
			isOnline,
		} as unknown as typeof networkStatusServiceSpy;

		notificationServiceSpy = {
			show: vi.fn().mockName('NotificationService.show'),
			addHistory: vi.fn().mockName('NotificationService.addHistory'),
			success: vi.fn().mockName('NotificationService.success'),
			error: vi.fn().mockName('NotificationService.error'),
			info: vi.fn().mockName('NotificationService.info'),
			warning: vi.fn().mockName('NotificationService.warning'),
		} as unknown as MockedObject<NotificationService>;

		notificationsEnabledSignal = signal(true);

		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				MqttService,
				{ provide: UserTokenService, useValue: userTokenServiceSpy },
				{
					provide: NetworkStatusService,
					useValue: networkStatusServiceSpy,
				},
				{
					provide: NotificationService,
					useValue: notificationServiceSpy,
				},
				{
					provide: NOTIFICATIONS_ENABLED,
					useValue: notificationsEnabledSignal,
				},
				{ provide: ENVIRONMENT, useValue: mockEnv },
				{ provide: WINDOW, useValue: mockWindow },
			],
		});

		_httpMock = TestBed.inject(HttpTestingController);
		service = TestBed.inject(MqttService);
		vi.spyOn(service as any, 'loadMqttLibrary').mockResolvedValue({
			connect: () => {
				throw new Error('createMqttClient must be stubbed');
			},
		});
	});

	afterEach(() => {
		service.disconnect();
	});

	describe('Broker URL and Protocol Resolution (getBrokerConfig)', () => {
		it('should return ws URL and ws protocol on HTTP without env var', () => {
			mockWindow.location.protocol = 'http:';
			mockWindow.location.hostname = 'localhost';
			mockEnv.mqttBrokerUrl = undefined;

			const config = service.getBrokerConfig();
			expect(config.brokerUrl).toBe('ws://localhost:8083/mqtt');
			expect(config.protocol).toBe('ws');
		});

		it('should return wss URL and wss protocol on HTTPS without env var', () => {
			mockWindow.location.protocol = 'https:';
			mockWindow.location.host = 'gatuno.canto.internal';
			mockEnv.mqttBrokerUrl = undefined;

			const config = service.getBrokerConfig();
			expect(config.brokerUrl).toBe('wss://gatuno.canto.internal/mqtt');
			expect(config.protocol).toBe('wss');
		});

		it('should preserve wss URL when configured in env', () => {
			mockWindow.location.protocol = 'https:';
			mockEnv.mqttBrokerUrl = 'wss://gatuno.canto.internal/mqtt/';

			const config = service.getBrokerConfig();
			expect(config.brokerUrl).toBe('wss://gatuno.canto.internal/mqtt/');
			expect(config.protocol).toBe('wss');
		});

		it('should automatically upgrade ws to wss when page is loaded over HTTPS', () => {
			mockWindow.location.protocol = 'https:';
			mockEnv.mqttBrokerUrl = 'ws://gatuno.canto.internal/mqtt/';

			const config = service.getBrokerConfig();
			expect(config.brokerUrl).toBe('wss://gatuno.canto.internal/mqtt/');
			expect(config.protocol).toBe('wss');
		});

		it('should keep ws URL when page is loaded over HTTP', () => {
			mockWindow.location.protocol = 'http:';
			mockEnv.mqttBrokerUrl = 'ws://localhost:8083/mqtt';

			const config = service.getBrokerConfig();
			expect(config.brokerUrl).toBe('ws://localhost:8083/mqtt');
			expect(config.protocol).toBe('ws');
		});
	});

	it('should deliver reading progress messages with the row and its version', () => {
		const updatedAt = '2026-01-01T10:00:00.000Z';
		const received: unknown[] = [];
		service.progressSynced$.subscribe((row) => received.push(row));
		service.progressDeleted$.subscribe((event) => received.push(event));
		service.bookProgressDeleted$.subscribe((event) => received.push(event));
		const messages = [
			['progress:synced', { chapterId: 'c1', pageIndex: 3, updatedAt }],
			['progress:deleted', { chapterId: 'c1', updatedAt }],
			['progress:book:deleted', { bookId: 'b1', updatedAt }],
		] as const;

		for (const [event, payload] of messages) {
			(service as any).handleMessage(
				'users/user-123/reading-progress',
				JSON.stringify({ data: { event, payload } }),
			);
		}

		expect(received).toEqual(messages.map(([, payload]) => payload));
	});

	it('should show personal notifications only while the reader keeps them on', () => {
		const receive = () =>
			(service as any).handleMessage(
				'users/user-123/notifications',
				JSON.stringify({
					data: {
						event: 'book_request.approved',
						payload: { title: 'Pedido', message: 'Livro aprovado' },
					},
				}),
			);

		notificationsEnabledSignal.set(false);
		receive();
		expect(notificationServiceSpy.show).not.toHaveBeenCalled();
		expect(notificationServiceSpy.addHistory).not.toHaveBeenCalled();

		notificationsEnabledSignal.set(true);
		receive();
		expect(notificationServiceSpy.show).toHaveBeenCalledExactlyOnceWith(
			'Livro aprovado',
			'success',
		);
	});

	function createMockMqttClient(): {
		client: MockedObject<MqttClient>;
		emit: (event: string, ...args: unknown[]) => void;
	} {
		const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
		const client = {
			on: vi.fn().mockName('MqttClient.on'),
			end: vi.fn().mockName('MqttClient.end'),
			subscribe: vi.fn().mockName('MqttClient.subscribe'),
			unsubscribe: vi.fn().mockName('MqttClient.unsubscribe'),
			publish: vi.fn().mockName('MqttClient.publish'),
		};
		client.on.mockImplementation(((
			event: string,
			cb: (...args: unknown[]) => void,
		) => {
			const list = handlers.get(event) ?? [];
			list.push(cb);
			handlers.set(event, list);
			return client;
		}) as any);
		client.subscribe.mockReturnValue(client);
		client.unsubscribe.mockReturnValue(client);

		return {
			client: client as unknown as MockedObject<MqttClient>,
			emit: (event: string, ...args: unknown[]) => {
				for (const cb of handlers.get(event) ?? []) {
					cb(...args);
				}
			},
		};
	}

	describe('Connection Lifecycle', () => {
		let fakeClient: MockedObject<MqttClient>;

		beforeEach(() => {
			fakeClient = {
				on: vi.fn().mockName('MqttClient.on'),
				end: vi.fn().mockName('MqttClient.end'),
				subscribe: vi.fn().mockName('MqttClient.subscribe'),
				unsubscribe: vi.fn().mockName('MqttClient.unsubscribe'),
				publish: vi.fn().mockName('MqttClient.publish'),
			} as unknown as MockedObject<MqttClient>;
			fakeClient.on.mockReturnValue(fakeClient);
			fakeClient.subscribe.mockReturnValue(fakeClient);
			fakeClient.unsubscribe.mockReturnValue(fakeClient);
		});

		it('should connect using resolved broker config and credentials', async () => {
			mockWindow.location.protocol = 'https:';
			mockEnv.mqttBrokerUrl = 'wss://gatuno.canto.internal/mqtt/';

			const mqttConnectSpy = vi
				.spyOn(service as any, 'createMqttClient')
				.mockReturnValue(fakeClient);

			service.connect();
			await settleLibraryLoad();

			expect(mqttConnectSpy).toHaveBeenCalledWith(
				expect.any(Function),
				'wss://gatuno.canto.internal/mqtt/',
				expect.objectContaining({
					protocol: 'wss',
					username: 'user-123',
					password: 'mock-jwt-token',
				}),
			);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.CONNECTING,
			);
		});

		it('should not connect if token is missing', async () => {
			Object.defineProperty(userTokenServiceSpy, 'accessToken', {
				get: () => null,
			});
			const mqttConnectSpy = vi
				.spyOn(service as any, 'createMqttClient')
				.mockReturnValue(undefined);

			service.connect();
			await settleLibraryLoad();

			expect(mqttConnectSpy).not.toHaveBeenCalled();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
		});

		it('should disconnect cleanly and reset state', async () => {
			vi.spyOn(service as any, 'createMqttClient').mockReturnValue(
				fakeClient,
			);
			service.connect();
			await settleLibraryLoad();

			service.disconnect();

			expect(fakeClient.end).toHaveBeenCalled();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
			expect(service.connected()).toBe(false);
		});
	});

	describe('Dynamic Topics & Reconnect Ref-Counting', () => {
		it('should not inflate subscribedTopics ref-counts when connect fires multiple times', async () => {
			const mock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient').mockReturnValue(
				mock.client,
			);

			service.connect();
			await settleLibraryLoad();
			mock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications', 'books/global'] },
			});

			expect(vi.mocked(mock.client.subscribe).mock.calls.length).toBe(2);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
			expect((service as any).subscribedTopics.get('books/global')).toBe(
				1,
			);

			// Broker reconnect emits 'connect' again on the same client
			mock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: {
					topics: [
						'user/123/notifications',
						'books/global',
						'books/new-global',
					],
				},
			});

			// resubscribeAll() subscribes the 2 existing topics + 1 newly added dynamic topic = 3 new calls (5 total)
			expect(vi.mocked(mock.client.subscribe).mock.calls.length).toBe(5);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
			expect((service as any).subscribedTopics.get('books/global')).toBe(
				1,
			);
			expect(
				(service as any).subscribedTopics.get('books/new-global'),
			).toBe(1);
		});

		it('should preserve dynamicTopics without inflating ref-counts across offline/online reconnect', async () => {
			const firstMock = createMockMqttClient();
			const secondMock = createMockMqttClient();
			const createSpy = vi
				.spyOn(service as any, 'createMqttClient')
				.mockReturnValueOnce(firstMock.client)
				.mockReturnValueOnce(secondMock.client);

			service.connect();
			await settleLibraryLoad();
			firstMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			offline$.next();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.OFFLINE_PAUSED,
			);

			online$.next();
			await settleLibraryLoad();
			expect(createSpy).toHaveBeenCalledTimes(2);
			secondMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			// Only resubscribeAll() should subscribe on the new client, not a duplicate subscribeTopic()
			expect(
				vi.mocked(secondMock.client.subscribe).mock.calls.length,
			).toBe(1);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
		});

		it('should clear dynamicTopics on manual disconnect so a fresh connect re-subscribes', async () => {
			const firstMock = createMockMqttClient();
			const secondMock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient')
				.mockReturnValueOnce(firstMock.client)
				.mockReturnValueOnce(secondMock.client);

			service.connect();
			await settleLibraryLoad();
			firstMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			service.disconnect();
			expect((service as any).subscribedTopics.size).toBe(0);

			service.connect();
			await settleLibraryLoad();
			secondMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			expect(secondMock.client.subscribe).toHaveBeenCalledWith(
				'user/123/notifications',
				{ qos: 1 },
				expect.any(Function),
			);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
		});

		it('should ignore stale /interactions/mqtt-topics response if disconnected before it settles', async () => {
			const firstMock = createMockMqttClient();
			const secondMock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient')
				.mockReturnValueOnce(firstMock.client)
				.mockReturnValueOnce(secondMock.client);

			service.connect();
			await settleLibraryLoad();
			firstMock.emit('connect');
			const staleReq = _httpMock.expectOne('/interactions/mqtt-topics');

			// Disconnect before the in-flight HTTP response arrives, then reconnect
			service.disconnect();
			service.connect();
			await settleLibraryLoad();
			secondMock.emit('connect');

			staleReq.flush({
				data: { topics: ['user/stale/notifications'] },
			});

			expect(secondMock.client.subscribe).not.toHaveBeenCalledWith(
				'user/stale/notifications',
				expect.any(Object),
				expect.any(Function),
			);
			expect(
				(service as any).subscribedTopics.has(
					'user/stale/notifications',
				),
			).toBe(false);
			expect(
				(service as any).dynamicTopics.has('user/stale/notifications'),
			).toBe(false);

			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			expect(secondMock.client.subscribe).toHaveBeenCalledWith(
				'user/123/notifications',
				{ qos: 1 },
				expect.any(Function),
			);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
		});

		it('should clear dynamicTopics and subscribedTopics when disconnect is called while OFFLINE_PAUSED', async () => {
			const firstMock = createMockMqttClient();
			const secondMock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient')
				.mockReturnValueOnce(firstMock.client)
				.mockReturnValueOnce(secondMock.client);

			service.connect();
			await settleLibraryLoad();
			firstMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			offline$.next();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.OFFLINE_PAUSED,
			);

			service.disconnect();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
			expect((service as any).subscribedTopics.size).toBe(0);
			expect((service as any).dynamicTopics.size).toBe(0);

			service.connect();
			await settleLibraryLoad();
			secondMock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			expect(secondMock.client.subscribe).toHaveBeenCalledWith(
				'user/123/notifications',
				{ qos: 1 },
				expect.any(Function),
			);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
		});

		it('should allow subsequent reconnect to subscribe if /interactions/mqtt-topics fails with HTTP error', async () => {
			const mock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient').mockReturnValue(
				mock.client,
			);

			service.connect();
			await settleLibraryLoad();
			mock.emit('connect');
			_httpMock
				.expectOne('/interactions/mqtt-topics')
				.flush('Server Error', {
					status: 500,
					statusText: 'Internal Server Error',
				});

			expect((service as any).dynamicTopics.size).toBe(0);
			expect((service as any).subscribedTopics.size).toBe(0);

			mock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: ['user/123/notifications'] },
			});

			expect(mock.client.subscribe).toHaveBeenCalledWith(
				'user/123/notifications',
				{ qos: 1 },
				expect.any(Function),
			);
			expect(
				(service as any).subscribedTopics.get('user/123/notifications'),
			).toBe(1);
		});

		it('should unsubscribe both chapterTopic and bookTopic on watchChapter teardown when no other watcher is active', async () => {
			const mock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient').mockReturnValue(
				mock.client,
			);

			service.connect();
			await settleLibraryLoad();
			mock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: [] },
			});

			const sub = service.watchChapter('ch-1', 'book-1').subscribe();
			expect(mock.client.subscribe).toHaveBeenCalledWith(
				'books/events/chapter/ch-1',
				{ qos: 1 },
				expect.any(Function),
			);
			expect(mock.client.subscribe).toHaveBeenCalledWith(
				'books/events/book/book-1',
				{ qos: 1 },
				expect.any(Function),
			);

			sub.unsubscribe();

			expect(mock.client.unsubscribe).toHaveBeenCalledWith(
				'books/events/chapter/ch-1',
			);
			expect(mock.client.unsubscribe).toHaveBeenCalledWith(
				'books/events/book/book-1',
			);
			expect(
				(service as any).subscribedTopics.has(
					'books/events/chapter/ch-1',
				),
			).toBe(false);
			expect(
				(service as any).subscribedTopics.has(
					'books/events/book/book-1',
				),
			).toBe(false);
		});

		it('should keep bookTopic subscribed while concurrent watchBook is active and unsubscribe when both tear down', async () => {
			const mock = createMockMqttClient();
			vi.spyOn(service as any, 'createMqttClient').mockReturnValue(
				mock.client,
			);

			service.connect();
			await settleLibraryLoad();
			mock.emit('connect');
			_httpMock.expectOne('/interactions/mqtt-topics').flush({
				data: { topics: [] },
			});

			const bookSub = service.watchBook('book-1').subscribe();
			const chapterSub = service
				.watchChapter('ch-1', 'book-1')
				.subscribe();

			expect(
				(service as any).subscribedTopics.get(
					'books/events/book/book-1',
				),
			).toBe(2);
			expect(
				(service as any).subscribedTopics.get(
					'books/events/chapter/ch-1',
				),
			).toBe(1);

			chapterSub.unsubscribe();

			expect(mock.client.unsubscribe).toHaveBeenCalledWith(
				'books/events/chapter/ch-1',
			);
			expect(mock.client.unsubscribe).not.toHaveBeenCalledWith(
				'books/events/book/book-1',
			);
			expect(
				(service as any).subscribedTopics.get(
					'books/events/book/book-1',
				),
			).toBe(1);

			bookSub.unsubscribe();

			expect(mock.client.unsubscribe).toHaveBeenCalledWith(
				'books/events/book/book-1',
			);
			expect(
				(service as any).subscribedTopics.has(
					'books/events/book/book-1',
				),
			).toBe(false);
		});
	});

	describe('Lazy library load races', () => {
		interface PendingLoad {
			resolve: () => void;
			reject: (error: Error) => void;
		}
		let loads: PendingLoad[];
		let createSpy: Mock;
		let clients: {
			client: MockedObject<MqttClient>;
			emit: (event: string, ...args: unknown[]) => void;
		}[];

		beforeEach(() => {
			loads = [];
			clients = [];
			((service as any).loadMqttLibrary as Mock).mockImplementation(
				() =>
					new Promise((resolve, reject) => {
						loads.push({
							resolve: () => resolve({ connect: () => {} }),
							reject,
						});
					}),
			);
			createSpy = vi
				.spyOn(service as any, 'createMqttClient')
				.mockImplementation(() => {
					const mock = createMockMqttClient();
					clients.push(mock);
					return mock.client;
				}) as Mock;
		});

		it('should not open a connection when disconnected before the library arrives', async () => {
			service.connect();
			service.disconnect();
			loads[0].resolve();
			await settleLibraryLoad();

			expect(createSpy).not.toHaveBeenCalled();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
		});

		it('should not open a connection when destroyed before the library arrives', async () => {
			service.connect();
			service.ngOnDestroy();
			loads[0].resolve();
			await settleLibraryLoad();

			expect(createSpy).not.toHaveBeenCalled();
		});

		it('should open a single client when connect is called again while loading', async () => {
			service.connect();
			service.connect();
			for (const load of loads) load.resolve();
			await settleLibraryLoad();

			expect(createSpy).toHaveBeenCalledTimes(1);
		});

		it('should let only the latest attempt open a client after disconnect and reconnect', async () => {
			service.connect();
			service.disconnect();
			service.connect();
			loads[0].resolve();
			await settleLibraryLoad();
			expect(createSpy).not.toHaveBeenCalled();

			loads[1].resolve();
			await settleLibraryLoad();
			expect(createSpy).toHaveBeenCalledTimes(1);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.CONNECTING,
			);
		});

		it('should pause when the network drops while loading and connect once it returns', async () => {
			service.connect();
			offline$.next();
			loads[0].resolve();
			await settleLibraryLoad();
			expect(createSpy).not.toHaveBeenCalled();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.OFFLINE_PAUSED,
			);

			online$.next();
			loads[1].resolve();
			await settleLibraryLoad();
			expect(createSpy).toHaveBeenCalledTimes(1);
		});

		it('should wait for the network instead of loading the library while offline', async () => {
			isOnline.set(false);
			service.connect();
			expect(loads.length).toBe(0);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.OFFLINE_PAUSED,
			);

			isOnline.set(true);
			online$.next();
			loads[0].resolve();
			await settleLibraryLoad();
			expect(createSpy).toHaveBeenCalledTimes(1);
		});

		it('should report a failed load and retry when the network returns', async () => {
			const errors: string[] = [];
			service.error$.subscribe(({ message }) => errors.push(message));

			service.connect();
			loads[0].reject(new Error('chunk unavailable'));
			await settleLibraryLoad();
			expect(errors).toEqual(['chunk unavailable']);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.ERROR,
			);

			online$.next();
			loads[1].resolve();
			await settleLibraryLoad();
			expect(createSpy).toHaveBeenCalledTimes(1);
		});

		it('should connect with the token that is current when the library arrives', async () => {
			let token: string | null = 'old-token';
			Object.defineProperty(userTokenServiceSpy, 'accessToken', {
				get: () => token,
			});

			service.connect();
			token = 'refreshed-token';
			loads[0].resolve();
			await settleLibraryLoad();

			expect(vi.mocked(createSpy).mock.lastCall![2].password).toBe(
				'refreshed-token',
			);
		});

		it('should subscribe topics that were watched while the library was loading', async () => {
			service.connect();
			service.watchBook('book-1').subscribe();
			loads[0].resolve();
			await settleLibraryLoad();
			clients[0].emit('connect');

			expect(clients[0].client.subscribe).toHaveBeenCalledTimes(1);

			expect(clients[0].client.subscribe).toHaveBeenCalledWith(
				'books/events/book/book-1',
				{ qos: 1 },
				expect.any(Function),
			);
		});

		it('should ignore late events from a client that was already replaced', async () => {
			service.connect();
			loads[0].resolve();
			await settleLibraryLoad();
			clients[0].emit('connect');

			service.disconnect();
			service.connect();
			clients[0].emit('error', new Error('Not authorized'));
			clients[0].emit('close');
			loads[1].resolve();
			await settleLibraryLoad();
			clients[1].emit('connect');

			expect(service.connected()).toBe(true);
			expect(clients[1].client.end).not.toHaveBeenCalled();
		});
	});

	describe('Token renewal while connected', () => {
		let refresh$: Subject<{
			accessToken: string;
		}>;
		let clients: {
			client: MockedObject<MqttClient>;
			emit: (event: string, ...args: unknown[]) => void;
			options: IClientOptions;
		}[];

		const lastClient = () => clients[clients.length - 1];

		const renewToken = (token: string) => {
			accessToken.set(token);
			refresh$.next({ accessToken: token });
			refresh$.complete();
		};

		const connectAndWatchBook = async () => {
			service.connect();
			service.watchBook('book-1').subscribe();
			await settleLibraryLoad();
			lastClient().emit('connect');
		};

		const refuse = () =>
			lastClient().emit(
				'error',
				new Error('Connection refused: Not authorized'),
			);

		const dropAndRefuseReconnection = () => {
			lastClient().emit('close');
			lastClient().emit('reconnect');
			refuse();
		};

		beforeEach(() => {
			clients = [];
			refresh$ = new Subject();
			userTokenServiceSpy.refreshTokens.mockImplementation(() =>
				refresh$.asObservable(),
			);
			vi.spyOn(service as any, 'createMqttClient').mockImplementation(((
				_connect: unknown,
				_url: string,
				options: IClientOptions,
			) => {
				const mock = createMockMqttClient();
				Object.assign(mock.client, { options });
				clients.push({ ...mock, options });
				return mock.client;
			}) as any);
			TestBed.tick();
		});

		it('should reconnect with the token that is current, not the one it was created with', async () => {
			await connectAndWatchBook();
			accessToken.set('renewed-token');

			lastClient().emit('close');
			lastClient().emit('reconnect');

			expect(clients.length).toBe(1);
			expect(lastClient().options.password).toBe('renewed-token');
			expect(lastClient().options.username).toBe('user-123');
		});

		it('should not reconnect with the old token after sign out', async () => {
			await connectAndWatchBook();
			accessToken.set(null);

			lastClient().emit('close');
			lastClient().emit('reconnect');

			expect(lastClient().client.end).toHaveBeenCalled();
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
		});

		it('should renew a token refused by the broker, reconnect and keep the watched topics', async () => {
			await connectAndWatchBook();
			dropAndRefuseReconnection();

			expect(userTokenServiceSpy.refreshTokens).toHaveBeenCalledTimes(1);

			expect(userTokenServiceSpy.refreshTokens).toHaveBeenCalledWith(
				'mock-jwt-token',
			);
			expect(clients[0].client.end).toHaveBeenCalled();
			expect(service.connected()).toBe(false);

			renewToken('renewed-token');
			await settleLibraryLoad();
			expect(clients.length).toBe(2);
			expect(lastClient().options.password).toBe('renewed-token');

			lastClient().emit('connect');
			expect(service.connected()).toBe(true);
			expect(lastClient().client.subscribe).toHaveBeenCalledWith(
				'books/events/book/book-1',
				{ qos: 1 },
				expect.any(Function),
			);
		});

		it('should give up when the renewed token is refused too', async () => {
			await connectAndWatchBook();
			dropAndRefuseReconnection();
			renewToken('renewed-token');
			await settleLibraryLoad();
			refuse();

			expect(userTokenServiceSpy.refreshTokens).toHaveBeenCalledTimes(1);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
			accessToken.set('another-token');
			TestBed.tick();
			await settleLibraryLoad();
			expect(clients.length).toBe(2);
		});

		it('should reconnect with the next token when the renewal itself fails', async () => {
			await connectAndWatchBook();
			dropAndRefuseReconnection();
			refresh$.error(new Error('offline'));
			await settleLibraryLoad();
			expect(clients.length).toBe(1);

			accessToken.set('later-token');
			TestBed.tick();
			await settleLibraryLoad();

			expect(clients.length).toBe(2);
			expect(lastClient().options.password).toBe('later-token');
		});

		it('should open a single client when the token arrives both ways', async () => {
			await connectAndWatchBook();
			dropAndRefuseReconnection();
			renewToken('renewed-token');
			TestBed.tick();
			await settleLibraryLoad();

			expect(clients.length).toBe(2);
		});

		it('should stay disconnected when the user signs out during the renewal', async () => {
			await connectAndWatchBook();
			dropAndRefuseReconnection();
			service.disconnect();
			renewToken('renewed-token');
			TestBed.tick();
			await settleLibraryLoad();

			expect(clients.length).toBe(1);
			expect(service.connectionState()).toBe(
				WebSocketConnectionState.DISCONNECTED,
			);
		});
	});
});
