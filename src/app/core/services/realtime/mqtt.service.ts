import { HttpClient } from '@angular/common/http';
import {
	DestroyRef,
	Inject,
	Injectable,
	inject,
	OnDestroy,
	signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { BookEvents } from '@constants/book-events.constants';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ENVIRONMENT, Environment } from '@core/tokens/environment.token';
import { NOTIFICATIONS_ENABLED } from '@core/tokens/notifications-enabled.token';
import { WINDOW } from '@core/tokens/window.token';
import {
	BookEvent,
	ChapterEvent,
	CoverEvent,
	NewChaptersEvent,
	ScrapingEvent,
	UpdateCompletedEvent,
	UpdateFailedEvent,
	UpdateStartedEvent,
} from '@models/book-events.model';
import {
	BookProgressDeletedEvent,
	ProgressDeletedEvent,
	ServerProgress,
} from '@models/reading-progress-events.model';
import {
	isValidTransition,
	WebSocketConnectionState,
} from '@models/websocket-state.model';
import {
	LogLevel,
	logConnectionEvent,
	logStateTransition,
	logWebSocketError,
} from '@shared/utils/websocket-logger.utils';
import type { connect, IClientOptions, MqttClient } from 'mqtt';
import { Observable, Subject, Subscription } from 'rxjs';
import { NetworkStatusService } from './network-status.service';

type MqttConnect = typeof connect;

export type MqttPayloadData =
	| BookEvent
	| ChapterEvent
	| CoverEvent
	| NewChaptersEvent
	| ScrapingEvent
	| UpdateCompletedEvent
	| UpdateFailedEvent
	| UpdateStartedEvent
	| ServerProgress
	| object
	| string
	| number
	| boolean
	| null;

export interface MqttPayload {
	event: string;
	payload: MqttPayloadData;
}

interface NotificationPayload {
	title?: string;
	message?: string;
	type?: string;
}

export interface MqttWatchEvent {
	type: string;
	data: MqttPayloadData;
}

@Injectable({
	providedIn: 'root',
})
export class MqttService implements OnDestroy {
	private http = inject(HttpClient);
	private client: MqttClient | null = null;
	/** Tentativa que ainda carrega a biblioteca; trocá-la ou zerá-la descarta a anterior. */
	private pendingConnection: symbol | null = null;
	/** Token que o broker recusou e que ainda não foi trocado por um aceito. */
	private rejectedToken: string | null = null;
	private destroyRef = inject(DestroyRef);

	private readonly _connected = signal<boolean>(false);
	private readonly _connectionState = signal<WebSocketConnectionState>(
		WebSocketConnectionState.DISCONNECTED,
	);

	public readonly connected = this._connected.asReadonly();
	public readonly connectionState = this._connectionState.asReadonly();

	private subscribedTopics = new Map<string, number>();
	private dynamicTopics = new Set<string>();
	private networkSubscription: Subscription | null = null;
	private readonly serviceName = 'MqttService';
	private readonly isBrowser: boolean;
	private reconnectAttempts = 0;
	private readonly maxReconnectAttempts = 10;

	// Subjects para eventos
	private bookCreatedSubject = new Subject<BookEvent>();
	private bookUpdatedSubject = new Subject<BookEvent>();
	private bookNewChaptersSubject = new Subject<NewChaptersEvent>();
	private bookUpdateStartedSubject = new Subject<UpdateStartedEvent>();
	private bookUpdateCompletedSubject = new Subject<UpdateCompletedEvent>();
	private bookUpdateFailedSubject = new Subject<UpdateFailedEvent>();
	private chaptersUpdatedSubject = new Subject<ChapterEvent>();
	private chapterUpdatedSubject = new Subject<ChapterEvent>();
	private chaptersFixSubject = new Subject<ChapterEvent>();
	private coverProcessedSubject = new Subject<CoverEvent>();
	private coverSelectedSubject = new Subject<CoverEvent>();
	private chapterScrapingStartedSubject = new Subject<ScrapingEvent>();
	private chapterScrapingCompletedSubject = new Subject<ScrapingEvent>();
	private chapterScrapingFailedSubject = new Subject<ScrapingEvent>();
	private progressSyncedSubject = new Subject<ServerProgress>();
	private progressDeletedSubject = new Subject<ProgressDeletedEvent>();
	private bookProgressDeletedSubject =
		new Subject<BookProgressDeletedEvent>();
	private bookLikedSubject = new Subject<unknown>();
	private bookUnlikedSubject = new Subject<unknown>();
	private bookDeletedSubject = new Subject<unknown>();
	private chapterDeletedSubject = new Subject<unknown>();
	private commentCreatedSubject = new Subject<unknown>();
	private commentDeletedSubject = new Subject<unknown>();
	private errorSubject = new Subject<{ message: string }>();

	// Observables públicos
	public readonly connected$ = toObservable(this._connected);
	public readonly connectionState$ = toObservable(this._connectionState);

	public bookCreated$ = this.bookCreatedSubject.asObservable();
	public bookUpdated$ = this.bookUpdatedSubject.asObservable();
	public bookNewChapters$ = this.bookNewChaptersSubject.asObservable();
	public bookUpdateStarted$ = this.bookUpdateStartedSubject.asObservable();
	public bookUpdateCompleted$ =
		this.bookUpdateCompletedSubject.asObservable();
	public bookUpdateFailed$ = this.bookUpdateFailedSubject.asObservable();
	public chaptersUpdated$ = this.chaptersUpdatedSubject.asObservable();
	public chapterUpdated$ = this.chapterUpdatedSubject.asObservable();
	public chaptersFix$ = this.chaptersFixSubject.asObservable();
	public coverProcessed$ = this.coverProcessedSubject.asObservable();
	public coverSelected$ = this.coverSelectedSubject.asObservable();
	public chapterScrapingStarted$ =
		this.chapterScrapingStartedSubject.asObservable();
	public chapterScrapingCompleted$ =
		this.chapterScrapingCompletedSubject.asObservable();
	public chapterScrapingFailed$ =
		this.chapterScrapingFailedSubject.asObservable();
	public progressSynced$ = this.progressSyncedSubject.asObservable();
	public progressDeleted$ = this.progressDeletedSubject.asObservable();
	public bookProgressDeleted$ =
		this.bookProgressDeletedSubject.asObservable();
	public bookLiked$ = this.bookLikedSubject.asObservable();
	public bookUnliked$ = this.bookUnlikedSubject.asObservable();
	public bookDeleted$ = this.bookDeletedSubject.asObservable();
	public chapterDeleted$ = this.chapterDeletedSubject.asObservable();
	public commentCreated$ = this.commentCreatedSubject.asObservable();
	public commentDeleted$ = this.commentDeletedSubject.asObservable();
	public error$ = this.errorSubject.asObservable();

	private readonly notificationsEnabled = inject(NOTIFICATIONS_ENABLED, {
		optional: true,
	});

	constructor(
		private userTokenService: UserTokenService,
		private networkStatusService: NetworkStatusService,
		private notificationService: NotificationService,
		@Inject(ENVIRONMENT) private env: Environment,
		@Inject(WINDOW) private window: Window,
	) {
		this.isBrowser = typeof this.window.location !== 'undefined';
		this.setupNetworkListener();
		toObservable(this.userTokenService.accessTokenSignal)
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe(() => this.reconnectWithRenewedToken());
	}

	ngOnDestroy(): void {
		this.networkSubscription?.unsubscribe();
		this.disconnect();
	}

	private transitionTo(
		newState: WebSocketConnectionState,
		reason?: string,
	): void {
		const currentState = this._connectionState();
		if (currentState === newState) return;

		if (!isValidTransition(currentState, newState)) {
			logWebSocketError(
				this.serviceName,
				new Error(`Transição inválida: ${currentState} → ${newState}`),
				'State machine violation',
			);
			return;
		}

		logStateTransition(this.serviceName, currentState, newState, reason);
		this._connectionState.set(newState);
	}

	private setupNetworkListener(): void {
		this.networkSubscription =
			this.networkStatusService.wentOffline$.subscribe(() => {
				logConnectionEvent(
					this.serviceName,
					'offline',
					'Rede offline - pausando MQTT',
					LogLevel.INFO,
				);
				this.disconnectForOffline();
			});

		this.networkStatusService.wentOnline$
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe(() => {
				const state = this._connectionState();
				const libraryFailedToLoad =
					state === WebSocketConnectionState.ERROR && !this.client;
				if (
					state === WebSocketConnectionState.OFFLINE_PAUSED ||
					libraryFailedToLoad
				) {
					logConnectionEvent(
						this.serviceName,
						'online',
						'Rede online - reconectando MQTT',
						LogLevel.INFO,
					);
					this.connect();
				}
			});
	}

	private isAuthError(err: Error): boolean {
		const message = err.message?.toLowerCase() ?? '';
		return (
			message.includes('not authorized') ||
			message.includes('bad username or password') ||
			message.includes('identifier rejected') ||
			message.includes('connection refused')
		);
	}

	private recoverFromRejectedToken(token: string): void {
		this.dropConnection();
		this._connected.set(false);
		this.rejectedToken = token;
		// Se a renovação falhar agora, o próximo token que chegar reconecta.
		this.userTokenService.refreshTokens(token).subscribe({
			next: () => this.reconnectWithRenewedToken(),
			error: () => {},
		});
	}

	private reconnectWithRenewedToken(): void {
		if (
			this.rejectedToken &&
			this.rejectedToken !== this.userTokenService.accessToken
		) {
			this.connect();
		}
	}

	private disconnectForOffline(): void {
		if (this.client || this.pendingConnection) {
			this.dropConnection();
			this.transitionTo(
				WebSocketConnectionState.OFFLINE_PAUSED,
				'Rede offline',
			);
			this._connected.set(false);
		}
	}

	private dropConnection(): void {
		this.pendingConnection = null;
		this.client?.end(true);
		this.client = null;
	}

	connect(): void {
		if (!this.isBrowser) return;

		const currentState = this._connectionState();
		if (
			currentState === WebSocketConnectionState.CONNECTED ||
			currentState === WebSocketConnectionState.CONNECTING
		) {
			return;
		}

		const token = this.userTokenService.accessToken;
		if (!token) {
			this.transitionTo(
				WebSocketConnectionState.DISCONNECTED,
				'Token não encontrado',
			);
			return;
		}

		this.transitionTo(
			WebSocketConnectionState.CONNECTING,
			'Iniciando conexão MQTT',
		);

		// Sem rede o import() só falharia; quem retoma é o evento de volta da rede.
		if (!this.networkStatusService.isOnline()) {
			this.transitionTo(
				WebSocketConnectionState.OFFLINE_PAUSED,
				'Rede offline',
			);
			return;
		}

		void this.loadLibraryAndOpenClient();
	}

	private async loadLibraryAndOpenClient(): Promise<void> {
		this.dropConnection();
		const attempt = Symbol('mqtt-connection');
		this.pendingConnection = attempt;

		try {
			const { connect } = await this.loadMqttLibrary();
			if (this.pendingConnection === attempt) this.openClient(connect);
		} catch (error) {
			if (this.pendingConnection === attempt) {
				this.handleLoadFailure(error);
			}
		} finally {
			if (this.pendingConnection === attempt) {
				this.pendingConnection = null;
			}
		}
	}

	protected loadMqttLibrary(): Promise<{ connect: MqttConnect }> {
		return import('mqtt');
	}

	private handleLoadFailure(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		logWebSocketError(
			this.serviceName,
			error,
			'Falha ao carregar o cliente MQTT',
		);
		this.errorSubject.next({ message });
		this.transitionTo(WebSocketConnectionState.ERROR, message);
	}

	private openClient(connect: MqttConnect): void {
		// O token pode ter sido renovado ou removido enquanto a biblioteca carregava.
		const token = this.userTokenService.accessToken;
		if (!token) {
			this.transitionTo(
				WebSocketConnectionState.DISCONNECTED,
				'Token não encontrado',
			);
			return;
		}

		const { brokerUrl, protocol } = this.getBrokerConfig();

		this.client = this.createMqttClient(connect, brokerUrl, {
			protocolId: 'MQTT',
			protocolVersion: 4,
			clientId: `gatuno_web_${Math.random().toString(16).substring(2, 8)}`,
			...this.buildCredentials(token),
			protocol,
			keepalive: 5,
			clean: true,
			reconnectPeriod: 5000,
		});

		this.setupClientListeners();
	}

	private buildCredentials(
		token: string,
	): Pick<IClientOptions, 'username' | 'password'> {
		return {
			username: this.userTokenService.userIdSignal() || 'gatuno-user',
			password: token,
		};
	}

	protected createMqttClient(
		connect: MqttConnect,
		brokerUrl: string,
		options: IClientOptions,
	): MqttClient {
		return connect(brokerUrl, options);
	}

	/**
	 * Determina a URL e o protocolo do broker MQTT com base no ambiente e segurança (HTTP vs HTTPS).
	 * Em páginas carregadas via HTTPS, conexões ws:// inseguras são proibidas pelos navegadores
	 * (Mixed Content / SecurityError), exigindo wss://.
	 */
	public getBrokerConfig(): { brokerUrl: string; protocol: 'ws' | 'wss' } {
		const isHttps = this.window.location?.protocol === 'https:';
		let brokerUrl = this.env.mqttBrokerUrl;

		if (brokerUrl) {
			if (isHttps && brokerUrl.startsWith('ws://')) {
				brokerUrl = brokerUrl.replace(/^ws:\/\//, 'wss://');
			}
		} else {
			const protocol = isHttps ? 'wss' : 'ws';
			const host = isHttps
				? this.window.location?.host || 'localhost'
				: `${this.window.location?.hostname || 'localhost'}:8083`;
			brokerUrl = `${protocol}://${host}/mqtt`;
		}

		const protocol: 'ws' | 'wss' = brokerUrl.startsWith('wss://')
			? 'wss'
			: 'ws';
		return { brokerUrl, protocol };
	}

	private setupClientListeners(): void {
		if (!this.client) return;
		const client = this.client;

		client.on('connect', () => {
			if (this.client !== client) return;
			logConnectionEvent(
				this.serviceName,
				'connected',
				'MQTT conectado',
				LogLevel.INFO,
			);
			this.transitionTo(
				WebSocketConnectionState.CONNECTED,
				'MQTT conectado com sucesso',
			);
			this._connected.set(true);
			this.reconnectAttempts = 0;
			this.rejectedToken = null;
			this.resubscribeAll();

			// Assinar tópicos globais dinamicamente via API
			const userId = this.userTokenService.userIdSignal();
			if (userId) {
				console.log(
					`[MQTT_DEBUG] Buscando tópicos dinâmicos na API...`,
				);
				this.http
					.get<{ data: { topics: string[] } }>(
						'/interactions/mqtt-topics',
					)
					.subscribe({
						next: (response) => {
							const topics = response.data?.topics;
							console.log(
								'[MQTT_DEBUG] Tópicos retornados pela API:',
								topics,
							);
							if (
								this.client === client &&
								this._connected() &&
								topics &&
								Array.isArray(topics)
							) {
								topics.forEach((topic) => {
									if (!this.dynamicTopics.has(topic)) {
										this.dynamicTopics.add(topic);
										this.subscribeTopic(topic);
									}
								});
							}
						},
						error: (err) => {
							console.error(
								'[MQTT_DEBUG] Falha ao buscar tópicos dinâmicos:',
								err,
							);
						},
					});
			} else {
				console.warn(
					`[MQTT_DEBUG] ⚠️ Nenhum UserID encontrado, pulando requisição de tópicos!`,
				);
			}
		});

		client.on('message', (topic, payload) => {
			if (this.client !== client) return;
			this.handleMessage(topic, payload.toString());
		});

		client.on('close', () => {
			if (this.client !== client) return;
			if (
				this._connectionState() !==
				WebSocketConnectionState.OFFLINE_PAUSED
			) {
				this.transitionTo(
					WebSocketConnectionState.DISCONNECTED,
					'MQTT desconectado',
				);
			}
			this._connected.set(false);
		});

		client.on('error', (err) => {
			if (this.client !== client) return;
			logWebSocketError(this.serviceName, err, 'Erro MQTT');
			this.errorSubject.next({ message: err.message });
			this.transitionTo(WebSocketConnectionState.ERROR, err.message);

			if (this.isAuthError(err)) {
				const token = String(client.options.password);
				const renewedTokenAlsoRejected =
					this.rejectedToken !== null && this.rejectedToken !== token;
				if (!renewedTokenAlsoRejected) {
					this.recoverFromRejectedToken(token);
					return;
				}
				logConnectionEvent(
					this.serviceName,
					'auth-error',
					'Credenciais MQTT inválidas/expiradas - interrompendo reconexão automática',
					LogLevel.WARN,
				);
				this.disconnect();
			}
		});

		client.on('reconnect', () => {
			if (this.client !== client) return;
			this.reconnectAttempts += 1;
			if (this.reconnectAttempts > this.maxReconnectAttempts) {
				logConnectionEvent(
					this.serviceName,
					'reconnect-limit',
					`Limite de ${this.maxReconnectAttempts} tentativas de reconexão MQTT atingido - desistindo`,
					LogLevel.WARN,
				);
				this.disconnect();
				return;
			}

			const token = this.userTokenService.accessToken;
			if (!token) {
				this.disconnect();
				return;
			}
			// O mqtt.js monta cada reconexão com as opções da criação do cliente.
			Object.assign(client.options, this.buildCredentials(token));

			this.transitionTo(
				WebSocketConnectionState.RECONNECTING,
				'Tentativa de reconexão MQTT',
			);
		});
	}

	private handleMessage(topic: string, messageStr: string): void {
		console.log(
			`[MQTT_DEBUG] 📥 MENSAGEM RECEBIDA | Tópico: [${topic}] | Conteúdo:`,
			messageStr,
		);
		try {
			const parsed = JSON.parse(messageStr);
			// Extrai o dado real caso venha empacotado (ex: NestJS Microservices envia { pattern: "...", data: { ... } })
			const data = (parsed.data ? parsed.data : parsed) as MqttPayload;

			// Lógica de notificação pessoal
			if (topic.includes('/notifications')) {
				if (this.notificationsEnabled && !this.notificationsEnabled()) {
					console.log(
						'[MQTT_DEBUG] 🚫 Notificação ignorada pois o usuário desativou nas configurações.',
					);
					return;
				}

				const eventName = data.event;
				const notification = (data.payload ??
					{}) as NotificationPayload;

				let type: 'info' | 'success' | 'warning' | 'error' = 'info';
				if (eventName === 'book_request.approved') type = 'success';
				if (eventName === 'book_request.rejected') type = 'error';
				if (eventName === 'system.alert') type = 'info';

				this.notificationService.addHistory({
					title: notification.title || 'Sistema',
					message: notification.message || 'Nova notificação',
					type: type,
				});

				this.notificationService.show(
					notification.message || 'Nova notificação',
					type,
				);
				return;
			}

			// Roteamento de eventos Book
			switch (data.event) {
				case BookEvents.CREATED:
					this.bookCreatedSubject.next(data.payload as BookEvent);
					break;
				case BookEvents.UPDATED:
				case 'book.updated':
					this.bookUpdatedSubject.next(data.payload as BookEvent);
					break;
				case BookEvents.NEW_CHAPTERS:
					this.bookNewChaptersSubject.next(
						data.payload as NewChaptersEvent,
					);
					break;
				case BookEvents.UPDATE_STARTED:
					this.bookUpdateStartedSubject.next(
						data.payload as UpdateStartedEvent,
					);
					break;
				case BookEvents.UPDATE_COMPLETED:
					this.bookUpdateCompletedSubject.next(
						data.payload as UpdateCompletedEvent,
					);
					break;
				case BookEvents.UPDATE_FAILED:
					this.bookUpdateFailedSubject.next(
						data.payload as UpdateFailedEvent,
					);
					break;
				case BookEvents.CHAPTERS_UPDATED:
					this.chaptersUpdatedSubject.next(
						data.payload as ChapterEvent,
					);
					break;
				case BookEvents.CHAPTER_UPDATED:
					this.chapterUpdatedSubject.next(
						data.payload as ChapterEvent,
					);
					break;
				case BookEvents.CHAPTERS_FIX:
					this.chaptersFixSubject.next(data.payload as ChapterEvent);
					break;
				case BookEvents.SCRAPING_STARTED:
				case 'chapter.scraping.started':
					this.chapterScrapingStartedSubject.next(
						data.payload as ScrapingEvent,
					);
					break;
				case BookEvents.SCRAPING_COMPLETED:
					this.chapterScrapingCompletedSubject.next(
						data.payload as ScrapingEvent,
					);
					break;
				case BookEvents.SCRAPING_FAILED:
					this.chapterScrapingFailedSubject.next(
						data.payload as ScrapingEvent,
					);
					break;
				case BookEvents.COVER_PROCESSED:
					this.coverProcessedSubject.next(data.payload as CoverEvent);
					break;
				case BookEvents.COVER_SELECTED:
					this.coverSelectedSubject.next(data.payload as CoverEvent);
					break;
				case 'book.deleted':
					this.bookDeletedSubject.next(data.payload);
					break;
				case 'book.liked':
					this.bookLikedSubject.next(data.payload);
					break;
				case 'book.unliked':
					this.bookUnlikedSubject.next(data.payload);
					break;
				case 'chapter.deleted':
					this.chapterDeletedSubject.next(data.payload);
					break;
				case 'comment.created':
					this.commentCreatedSubject.next(data.payload);
					break;
				case 'comment.deleted':
					this.commentDeletedSubject.next(data.payload);
					break;
				// Progresso pessoal
				case 'progress:synced':
					this.progressSyncedSubject.next(
						data.payload as ServerProgress,
					);
					break;
				case 'progress:deleted':
					this.progressDeletedSubject.next(
						data.payload as ProgressDeletedEvent,
					);
					break;
				case 'progress:book:deleted':
					this.bookProgressDeletedSubject.next(
						data.payload as BookProgressDeletedEvent,
					);
					break;
			}
		} catch (e) {
			console.error('Falha ao parsear payload MQTT', e);
		}
	}

	disconnect(): void {
		this.dropConnection();
		this.rejectedToken = null;
		this.transitionTo(
			WebSocketConnectionState.DISCONNECTED,
			'Desconexão manual',
		);
		this._connected.set(false);
		this.subscribedTopics.clear();
		this.dynamicTopics.clear();
	}

	isConnected(): boolean {
		return this._connected();
	}

	private subscribeTopic(topic: string): void {
		// Contagem de referência: múltiplos watchers podem compartilhar o mesmo tópico
		// (ex: watchBook + watchChapter no mesmo livro). Só desinscrevemos de fato
		// quando o último interessado sair.
		const currentCount = this.subscribedTopics.get(topic) ?? 0;
		this.subscribedTopics.set(topic, currentCount + 1);

		if (currentCount > 0) {
			// Já estamos inscritos (ou a inscrição já está em fila); apenas somamos a referência.
			return;
		}

		if (!this.client || !this._connected()) {
			console.warn(
				`[MQTT_DEBUG] ⏳ Cliente offline/conectando. Inscrição salva em fila para o tópico: ${topic}`,
			);
			return;
		}

		this.client.subscribe(topic, { qos: 1 }, (err) => {
			if (!err) {
				console.log(
					`[MQTT_DEBUG] ✅ INSCRIÇÃO CONFIRMADA no tópico: ${topic}`,
				);
				logConnectionEvent(
					this.serviceName,
					'subscribe',
					`Inscrito no tópico: ${topic}`,
					LogLevel.DEBUG,
				);
			} else {
				logWebSocketError(
					this.serviceName,
					err,
					`Falha ao inscrever: ${topic}`,
				);
			}
		});
	}

	private unsubscribeTopic(topic: string): void {
		const currentCount = this.subscribedTopics.get(topic) ?? 0;
		if (currentCount <= 1) {
			this.subscribedTopics.delete(topic);
		} else {
			this.subscribedTopics.set(topic, currentCount - 1);
			// Ainda há outros watchers interessados neste tópico; não desinscrever do broker.
			return;
		}

		if (!this.client || !this._connected()) return;

		this.client.unsubscribe(topic);
	}

	private resubscribeAll(): void {
		for (const topic of this.subscribedTopics.keys()) {
			this.client?.subscribe(topic, { qos: 1 }, (err) => {
				if (err) {
					logWebSocketError(
						this.serviceName,
						err,
						`Falha ao reinscrever: ${topic}`,
					);
				}
			});
		}
	}

	watchBook(bookId: string): Observable<MqttWatchEvent> {
		const topic = `books/events/book/${bookId}`;
		this.subscribeTopic(topic);

		return new Observable((observer) => {
			const subscriptions = [
				this.bookUpdated$.subscribe((event) => {
					if (event.id === bookId)
						observer.next({
							type: BookEvents.UPDATED,
							data: event,
						});
				}),
				this.chaptersUpdated$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.CHAPTERS_UPDATED,
							data: event,
						});
				}),
				this.chapterScrapingStarted$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.SCRAPING_STARTED,
							data: event,
						});
				}),
				this.chapterScrapingCompleted$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.SCRAPING_COMPLETED,
							data: event,
						});
				}),
				this.chapterScrapingFailed$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.SCRAPING_FAILED,
							data: event,
						});
				}),
				this.coverProcessed$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.COVER_PROCESSED,
							data: event,
						});
				}),
				this.coverSelected$.subscribe((event) => {
					if (event.bookId === bookId)
						observer.next({
							type: BookEvents.COVER_SELECTED,
							data: event,
						});
				}),
			];

			return () => {
				subscriptions.forEach((sub) => {
					sub.unsubscribe();
				});
				this.unsubscribeTopic(topic);
			};
		});
	}

	watchChapter(
		chapterId: string,
		bookId: string,
	): Observable<MqttWatchEvent> {
		const chapterTopic = `books/events/chapter/${chapterId}`;
		const bookTopic = `books/events/book/${bookId}`;

		this.subscribeTopic(chapterTopic);
		this.subscribeTopic(bookTopic);

		return new Observable((observer) => {
			const subscriptions = [
				this.chapterUpdated$.subscribe((event) => {
					if (event.chapter?.id === chapterId)
						observer.next({
							type: BookEvents.CHAPTER_UPDATED,
							data: event,
						});
				}),
				this.chapterScrapingStarted$.subscribe((event) => {
					if (event.chapterId === chapterId)
						observer.next({
							type: BookEvents.SCRAPING_STARTED,
							data: event,
						});
				}),
				this.chapterScrapingCompleted$.subscribe((event) => {
					if (event.chapterId === chapterId)
						observer.next({
							type: BookEvents.SCRAPING_COMPLETED,
							data: event,
						});
				}),
				this.chapterScrapingFailed$.subscribe((event) => {
					if (event.chapterId === chapterId)
						observer.next({
							type: BookEvents.SCRAPING_FAILED,
							data: event,
						});
				}),
			];

			return () => {
				subscriptions.forEach((sub) => {
					sub.unsubscribe();
				});
				this.unsubscribeTopic(chapterTopic);
				this.unsubscribeTopic(bookTopic);
			};
		});
	}
}
