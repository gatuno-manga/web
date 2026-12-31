import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Inject, Injectable, inject, OnDestroy, signal } from '@angular/core';
import { isCsrfTokenInvalidError } from '@core/services/auth/refresh-error.util';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { BackgroundSyncRegistrationService } from '@core/services/realtime/background-sync-registration.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { ENVIRONMENT, Environment } from '@core/tokens/environment.token';
import { WINDOW } from '@core/tokens/window.token';
import {
	RemoteReadingProgress,
	SaveProgressDto,
	SyncReadingProgressDto,
	SyncReadingProgressResult,
	SyncResponse,
} from '@models/reading-progress-events.model';
import { buildApiUrl } from '@shared/utils/api-url.utils';
import {
	LogLevel,
	logConnectionEvent,
	logWebSocketError,
} from '@shared/utils/websocket-logger.utils';
import { IDBPDatabase, openDB } from 'idb';
import { firstValueFrom, from, of, Subject, Subscription } from 'rxjs';
import { map, timeout } from 'rxjs/operators';
import { BatchReadResult, ChapterService } from './chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from './reading-progress.service';

export interface SyncStatus {
	connected: boolean;
	syncing: boolean;
	pendingChanges: number;
}

@Injectable({
	providedIn: 'root',
})
export class ReadingProgressSyncService implements OnDestroy {
	private isBrowser: boolean;
	private pendingChanges: Map<string, SaveProgressDto> = new Map();
	private mqttSubscription: Subscription | null = null;
	private mqttConnectionSubscription: Subscription | null = null;
	private networkSubscription: Subscription | null = null;
	private readonly serviceName = 'ReadingProgressSync';
	private readonly baseUrl = 'users/me/reading-progress';
	private readonly MAX_BULK_ROWS = 500;
	/** O leitor não grava páginas enquanto não sabe onde o capítulo abre. */
	private readonly OPENING_WAIT_MS = 5_000;
	private readonly SYNC_TAG = 'sync-reading-progress';
	private dbPromise?: Promise<IDBPDatabase<unknown>>;

	private mqttService = inject(MqttService);
	private chapterService = inject(ChapterService);
	private flushQueue: Promise<void> = Promise.resolve();
	private stopListeningToWorker?: () => void;
	private isFlushingReadMarks = false;
	private pendingFlushRequested = false;

	// Estado da sincronização usando Signals
	private readonly _syncStatus = signal<SyncStatus>({
		connected: false,
		syncing: false,
		pendingChanges: 0,
	});
	public readonly syncStatus = this._syncStatus.asReadonly();

	// Eventos
	private progressSyncedSubject = new Subject<RemoteReadingProgress>();
	private progressDeletedSubject = new Subject<{ chapterId: string }>();
	private errorSubject = new Subject<{ message: string }>();

	// Observables públicos
	public progressSynced$ = this.progressSyncedSubject.asObservable();
	public progressDeleted$ = this.progressDeletedSubject.asObservable();
	public error$ = this.errorSubject.asObservable();

	constructor(
		private http: HttpClient,
		private userTokenService: UserTokenService,
		private localProgressService: ReadingProgressService,
		private networkStatusService: NetworkStatusService,
		private backgroundSyncService: BackgroundSyncRegistrationService,
		@Inject(ENVIRONMENT) private env: Environment,
		@Inject(WINDOW) private window: Window,
	) {
		this.isBrowser = typeof this.window.location !== 'undefined';

		if (this.isBrowser) {
			this.dbPromise = openDB('GatunoSyncDB', 1, {
				upgrade(db) {
					db.createObjectStore('keyval');
				},
			});

			this.setupNetworkListener();
			this.setupMqttListeners();
			this.stopListeningToWorker = this.backgroundSyncService.onSync(
				this.SYNC_TAG,
				() => this.syncPendingChanges(),
			);
		}
	}

	/**
	 * Data do servidor até onde este navegador já recebeu o progresso da conta.
	 * O servidor a compara com as datas dele, então nunca vem deste relógio.
	 */
	private async readServerSyncDate(
		userId: string,
	): Promise<Date | undefined> {
		try {
			const db = await this.dbPromise;
			return await db?.get('keyval', this.serverSyncKey(userId));
		} catch (e) {
			console.error('Failed to load the server sync date from IDB', e);
			return undefined;
		}
	}

	private async writeServerSyncDate(
		userId: string,
		date: Date,
	): Promise<void> {
		try {
			const db = await this.dbPromise;
			await db?.put('keyval', date, this.serverSyncKey(userId));
		} catch (e) {
			console.error('Failed to save the server sync date to IDB', e);
		}
	}

	private serverSyncKey(userId: string): string {
		return `server_sync_date_${userId}`;
	}

	ngOnDestroy(): void {
		this.stopListeningToWorker?.();
		this.mqttSubscription?.unsubscribe();
		this.mqttConnectionSubscription?.unsubscribe();
		this.networkSubscription?.unsubscribe();
	}

	private setupNetworkListener(): void {
		this.networkSubscription =
			this.networkStatusService.wentOnline$.subscribe(() => {
				void this.syncPendingChanges();
				void this.flushPendingReadMarks();
			});
	}

	private setupMqttListeners(): void {
		// Reflete o estado real da conexão MQTT em vez de assumir "conectado"
		// no instante em que connect() é chamado.
		this.mqttConnectionSubscription = this.mqttService.connected$.subscribe(
			(connected) => {
				this.updateSyncStatus({ connected });
			},
		);

		this.mqttSubscription = this.mqttService.progressSynced$.subscribe(
			async (response: SyncResponse) => {
				logConnectionEvent(
					this.serviceName,
					'event',
					'Resposta de sincronização recebida via MQTT',
					LogLevel.DEBUG,
				);

				if (response.success && response.progress) {
					const progress = response.progress;
					await this.localProgressService.storeServerProgress(
						progress,
					);
					this.progressSyncedSubject.next(progress);
				}

				if (response.conflict) {
					logConnectionEvent(
						this.serviceName,
						'event',
						'Conflito de sincronização detectado',
						LogLevel.WARN,
					);
				}
			},
		);
	}

	connect(): void {
		if (!this.isBrowser) return;
		this.mqttService.connect();
	}

	disconnect(): void {
		this.mqttService.disconnect();
		this.updateSyncStatus({ connected: false });
	}

	isConnected(): boolean {
		return this.mqttService.isConnected();
	}

	/**
	 * Envia um progresso que o chamador já gravou localmente. Nada pode ser
	 * aguardado antes do POST: ao fechar a aba, só o trecho síncrono roda.
	 */
	async saveProgress(progress: SaveProgressDto): Promise<void> {
		const progressData = {
			...progress,
			timestamp: progress.timestamp ?? Date.now(),
		};
		const { chapterId } = progressData;
		const userId = this.localProgressService.getCurrentUserId();
		const isGuest = this.localProgressService.isGuestUser();

		// Adiciona à fila de pendentes em memória
		this.pendingChanges.set(chapterId, progressData);
		this.updateSyncStatus({ pendingChanges: this.pendingChanges.size });

		// Tenta sincronizar via HTTP imediatamente
		try {
			await this.syncViaHttp(progressData, userId);
			this.forgetPendingChange(progressData);
		} catch (error) {
			if (this.isRefused(error)) {
				this.forgetPendingChange(progressData);
				return;
			}
			// Uma página mais nova já está a caminho; esta não deve chegar depois.
			if (this.pendingChanges.get(chapterId) !== progressData) return;

			logConnectionEvent(
				this.serviceName,
				'sync',
				'Falha no sync via HTTP. Background Sync agendado.',
				LogLevel.DEBUG,
			);

			// Só recorre ao Background Sync (IndexedDB + tag) quando o HTTP
			// imediato falha - offline, rede instável etc. Evita I/O extra
			// em toda gravação enquanto o usuário está online.
			if (!isGuest && this.isBrowser) {
				// A conta pode ter mudado durante o envio.
				const isSameAccount =
					this.userTokenService.userIdSignal() === userId;
				await this.localProgressService.enqueueSync({
					...progressData,
					userId,
					accessToken:
						(isSameAccount && this.userTokenService.accessToken) ||
						undefined,
					csrfToken:
						(isSameAccount && this.userTokenService.csrfToken) ||
						undefined,
					url: buildApiUrl(this.baseUrl, {
						isBrowser: true,
						apiUrl: this.env.apiURL,
						origin: this.window.location.origin,
					}),
				});

				this.backgroundSyncService
					.register(this.SYNC_TAG)
					.catch((error) =>
						logWebSocketError(
							this.serviceName,
							error,
							'Erro ao agendar o Background Sync',
						),
					);
			}
		}
	}

	async getProgress(chapterId: string): Promise<ReadingProgress | undefined> {
		const userId = this.localProgressService.getCurrentUserId();
		const localProgress = await this.localProgressService.getProgress(
			chapterId,
			userId,
		);

		if (!this.canSyncAuthenticated()) {
			return localProgress;
		}

		// Desistir de esperar não cancela o pedido: ele pode ser o que renova o
		// token para toda a aba, e a resposta ainda serve à próxima abertura.
		return firstValueFrom(
			from(this.fetchProgress(chapterId, userId, localProgress)).pipe(
				timeout({
					first: this.OPENING_WAIT_MS,
					with: () => of(localProgress),
				}),
			),
		);
	}

	private async fetchProgress(
		chapterId: string,
		userId: string,
		localProgress: ReadingProgress | undefined,
	): Promise<ReadingProgress | undefined> {
		try {
			this.assertCurrentAccount(userId);
			const remote = await firstValueFrom(
				this.http
					.get<{ data: RemoteReadingProgress | null }>(
						`${this.baseUrl}/chapter/${chapterId}`,
					)
					.pipe(map((res) => res.data)),
			);

			if (!remote) return localProgress;

			return await this.localProgressService.storeServerProgress(
				remote,
				userId,
			);
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Falha ao obter progresso do servidor, usando cache local',
			);
			return localProgress;
		}
	}

	async syncAll(): Promise<void> {
		if (!this.isBrowser) return;

		this.updateSyncStatus({ syncing: true });

		try {
			await this.syncAllViaHttp();
		} catch (error) {
			logWebSocketError(this.serviceName, error, 'Erro na sincronização');
			this.errorSubject.next({ message: 'Falha na sincronização' });
		} finally {
			this.updateSyncStatus({ syncing: false });
		}
	}

	/**
	 * Envia o que ficou pendente deste usuário. Passa pelo HttpClient, que
	 * renova na vez certa um token vencido enquanto não havia rede. Um pedido
	 * por vez, e cada um relê a fila, que pode ter mudado durante o anterior.
	 */
	syncPendingChanges(): Promise<void> {
		this.flushQueue = this.flushQueue
			.then(() => this.flushPendingChanges())
			.catch((error) =>
				logWebSocketError(
					this.serviceName,
					error,
					'Erro ao ler a fila de sincronização',
				),
			);
		return this.flushQueue;
	}

	private async flushPendingChanges(): Promise<void> {
		const userId = this.userTokenService.userIdSignal();
		if (
			!userId ||
			!this.canSyncAuthenticated() ||
			this.networkStatusService.isOffline()
		) {
			return;
		}

		const unsent =
			await this.localProgressService.getUnsentProgress(userId);
		for (const progress of unsent) {
			// Uma troca de conta no meio do envio mudaria o dono do progresso.
			if (this.userTokenService.userIdSignal() !== userId) return;
			try {
				await this.syncViaHttp(progress, userId);
				this.forgetPendingChange(progress);
			} catch (error) {
				logWebSocketError(
					this.serviceName,
					error,
					`Erro ao sincronizar ${progress.chapterId}`,
				);
				// O resto espera a próxima chance, sem insistir.
				if (
					error instanceof HttpErrorResponse &&
					error.status === 429
				) {
					return;
				}
			}
		}
	}

	private forgetPendingChange(sent: SaveProgressDto): void {
		const pending = this.pendingChanges.get(sent.chapterId);
		if (pending?.timestamp === sent.timestamp) {
			this.pendingChanges.delete(sent.chapterId);
			this.updateSyncStatus({ pendingChanges: this.pendingChanges.size });
		}
	}

	private static readonly NON_RETRYABLE_STATUSES = new Set([
		400, 403, 404, 422,
	]);

	/** Um 403 por CSRF passa com um token novo; os outros se repetiriam. */
	private isRefused(error: unknown): boolean {
		return (
			error instanceof HttpErrorResponse &&
			ReadingProgressSyncService.NON_RETRYABLE_STATUSES.has(
				error.status,
			) &&
			!isCsrfTokenInvalidError(error)
		);
	}

	private canSyncAuthenticated(): boolean {
		return (
			this.isBrowser &&
			(this.userTokenService.hasValidAccessToken ||
				this.userTokenService.hasValidRefreshToken)
		);
	}

	/**
	 * BatchReadResult currently exposes only `error?: string` without a status/code field.
	 * Treat 'not found' as settled so deleted chapters do not remain stuck in IndexedDB.
	 */
	private isSettledReadMark(item: BatchReadResult): boolean {
		return (
			item.success === true ||
			(typeof item.error === 'string' &&
				item.error.toLowerCase().includes('not found'))
		);
	}

	async markChapterRead(chapterId: string): Promise<void> {
		if (!this.canSyncAuthenticated()) {
			return;
		}

		const userId = this.localProgressService.getCurrentUserId();
		if (this.networkStatusService.isOffline()) {
			await this.localProgressService.enqueuePendingReadMark(
				chapterId,
				userId,
			);
			return;
		}

		try {
			await firstValueFrom(this.chapterService.markAsRead(chapterId));
		} catch (error) {
			if (
				error instanceof HttpErrorResponse &&
				ReadingProgressSyncService.NON_RETRYABLE_STATUSES.has(
					error.status,
				)
			) {
				console.warn(
					`Descartando markAsRead para ${chapterId} (status ${error.status})`,
					error,
				);
				return;
			}
			await this.localProgressService.enqueuePendingReadMark(
				chapterId,
				userId,
			);
		}
	}

	async flushPendingReadMarks(): Promise<void> {
		if (
			!this.canSyncAuthenticated() ||
			this.networkStatusService.isOffline()
		) {
			return;
		}
		if (this.isFlushingReadMarks) {
			this.pendingFlushRequested = true;
			return;
		}

		this.isFlushingReadMarks = true;
		try {
			const tokenUserId =
				this.userTokenService.userIdSignal() ?? undefined;
			const pending =
				await this.localProgressService.getPendingReadMarks(
					tokenUserId,
				);
			if (pending.length === 0) return;

			const userId = pending[0].userId;
			this.assertCurrentAccount(userId);
			const chapterIds = pending.map((item) => item.chapterId);
			const results: BatchReadResult[] = await firstValueFrom(
				this.chapterService.markManyAsRead(chapterIds),
			);

			const idsToRemove = results
				.filter((item) => this.isSettledReadMark(item))
				.map((item) => item.chapterId);

			if (idsToRemove.length > 0) {
				await this.localProgressService.removePendingReadMarks(
					idsToRemove,
					userId,
				);
			}
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro ao sincronizar marcações de leitura pendentes',
			);
		} finally {
			this.isFlushingReadMarks = false;
			if (this.pendingFlushRequested) {
				this.pendingFlushRequested = false;
				void this.flushPendingReadMarks();
			}
		}
	}

	async uploadProgress(
		progress: SaveProgressDto[],
		userId: string,
	): Promise<void> {
		if (progress.length === 0) return;

		try {
			const lastSyncAt = await this.readServerSyncDate(userId);
			let serverDate = lastSyncAt;
			for (let i = 0; i < progress.length; i += this.MAX_BULK_ROWS) {
				const batch = progress.slice(i, i + this.MAX_BULK_ROWS);
				const result = await this.syncBulkViaHttp(
					batch,
					lastSyncAt,
					userId,
				);
				await this.followBulkResult(batch, result, userId);
				for (const item of batch) {
					this.pendingChanges.delete(item.chapterId);
				}
				serverDate = new Date(result.lastSyncAt);
			}
			if (serverDate) await this.writeServerSyncDate(userId, serverDate);
			this.updateSyncStatus({ pendingChanges: this.pendingChanges.size });
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro ao sincronizar progresso em lote',
			);
			throw error;
		}
	}

	/**
	 * Um conflito não resolve o que só este navegador tem: a linha mais nova do
	 * servidor pode ser desta mesma conta. Ela continua pendente e vai pelo
	 * envio individual.
	 */
	private async followBulkResult(
		sent: SaveProgressDto[],
		{ synced, conflicts }: SyncReadingProgressResult,
		userId: string,
	): Promise<void> {
		for (const row of synced) {
			if (row.deleted) continue;
			const item = sent.find((p) => p.chapterId === row.chapterId);
			// Na mesma página a API pode responder a linha dela, sem a conclusão.
			const isAccepted = !item?.completed || row.completed;
			await this.localProgressService.storeServerProgress(
				row,
				userId,
				isAccepted ? item : undefined,
			);
		}
		for (const { remote } of conflicts) {
			if (remote.deleted) continue;
			await this.localProgressService.storeServerProgress(remote, userId);
		}
	}

	/** A conta pode mudar entre a leitura do progresso e o envio. */
	private assertCurrentAccount(userId: string): void {
		if (this.userTokenService.userIdSignal() !== userId) {
			throw new Error('O progresso é de outra conta');
		}
	}

	private async syncBulkViaHttp(
		progress: SaveProgressDto[],
		lastSyncAt: Date | undefined,
		userId: string,
	): Promise<SyncReadingProgressResult> {
		this.assertCurrentAccount(userId);
		const sanitizedProgress = progress.map((p) => {
			const { timestamp, ...rest } = p as unknown as Record<
				string,
				unknown
			>;
			return rest;
		});

		const dto: SyncReadingProgressDto = {
			progress: sanitizedProgress as unknown as SaveProgressDto[],
			lastSyncAt,
		};

		try {
			const response = await firstValueFrom(
				this.http
					.post<{ data: SyncReadingProgressResult }>(
						`${this.baseUrl}/sync`,
						dto,
					)
					.pipe(map((res) => res.data)),
			);
			logConnectionEvent(
				this.serviceName,
				'event',
				`${progress.length} itens sincronizados em lote via HTTP`,
				LogLevel.DEBUG,
			);
			return response;
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro na sincronização em lote via HTTP',
			);
			throw error;
		}
	}

	private async syncViaHttp(
		progress: SaveProgressDto,
		userId: string,
	): Promise<void> {
		this.assertCurrentAccount(userId);
		const payload = {
			chapterId: progress.chapterId,
			bookId: progress.bookId,
			pageIndex: progress.pageIndex,
			totalPages: progress.totalPages,
			completed: progress.completed,
		};

		try {
			const saved = await firstValueFrom(
				this.http
					.post<{ data: RemoteReadingProgress }>(
						this.baseUrl,
						payload,
						{ keepalive: true },
					)
					.pipe(map((res) => res.data)),
			);
			await this.localProgressService.storeServerProgress(
				saved,
				userId,
				progress,
			);
			logConnectionEvent(
				this.serviceName,
				'event',
				`Progresso sincronizado via HTTP: ${progress.chapterId}`,
				LogLevel.DEBUG,
			);
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro ao sincronizar via HTTP',
			);
			if (this.isRefused(error)) {
				await this.localProgressService.markRefused(
					progress.chapterId,
					progress,
					userId,
				);
			}
			throw error;
		}
	}

	private async syncAllViaHttp(): Promise<void> {
		const userId = this.localProgressService.getCurrentUserId();
		try {
			this.assertCurrentAccount(userId);
			const remoteProgress = await firstValueFrom(
				this.http
					.get<{ data: RemoteReadingProgress[] }>(this.baseUrl)
					.pipe(map((res) => res.data)),
			);

			for (const progress of remoteProgress) {
				await this.localProgressService.storeServerProgress(
					progress,
					userId,
				);
			}

			if (remoteProgress.length > 0) {
				const newest = Math.max(
					...remoteProgress.map((progress) =>
						new Date(
							progress.updatedAt ?? progress.timestamp,
						).getTime(),
					),
				);
				await this.writeServerSyncDate(userId, new Date(newest));
			}
			logConnectionEvent(
				this.serviceName,
				'event',
				`Sincronização HTTP completa: ${remoteProgress.length} itens`,
				LogLevel.INFO,
			);
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro na sincronização HTTP',
			);
			throw error;
		}
	}

	private updateSyncStatus(partial: Partial<SyncStatus>): void {
		this._syncStatus.update((state) => ({ ...state, ...partial }));
	}
}
