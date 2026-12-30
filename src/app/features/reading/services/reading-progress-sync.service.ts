import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Inject, Injectable, inject, OnDestroy, signal } from '@angular/core';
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
	SyncResponse,
} from '@models/reading-progress-events.model';
import {
	LogLevel,
	logConnectionEvent,
	logWebSocketError,
} from '@shared/utils/websocket-logger.utils';
import { IDBPDatabase, openDB } from 'idb';
import { firstValueFrom, Subject, Subscription } from 'rxjs';
import { map } from 'rxjs/operators';
import { BatchReadResult, ChapterService } from './chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from './reading-progress.service';

export interface SyncStatus {
	connected: boolean;
	syncing: boolean;
	lastSyncAt: Date | null;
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
	private dbPromise?: Promise<IDBPDatabase<unknown>>;

	private mqttService = inject(MqttService);
	private chapterService = inject(ChapterService);
	private isFlushingReadMarks = false;
	private pendingFlushRequested = false;

	// Estado da sincronização usando Signals
	private readonly _syncStatus = signal<SyncStatus>({
		connected: false,
		syncing: false,
		lastSyncAt: null,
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
		@Inject(ENVIRONMENT) _env: Environment,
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

			this.initLastSyncAt();
		}
	}

	private async initLastSyncAt(): Promise<void> {
		if (!this.dbPromise) return;
		try {
			const db = await this.dbPromise;
			const savedSync = await db.get('keyval', 'last_sync_at');
			if (savedSync) {
				this._syncStatus.update((state) => ({
					...state,
					lastSyncAt: new Date(savedSync),
				}));
			}
		} catch (e) {
			console.error('Failed to load last_sync_at from IDB', e);
		}
	}

	ngOnDestroy(): void {
		this.mqttSubscription?.unsubscribe();
		this.mqttConnectionSubscription?.unsubscribe();
		this.networkSubscription?.unsubscribe();
	}

	private setupNetworkListener(): void {
		this.networkSubscription =
			this.networkStatusService.wentOnline$.subscribe(() => {
				if (this.pendingChanges.size > 0) {
					this.syncPendingChanges();
				}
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
					await this.localProgressService.saveProgress(
						progress.chapterId,
						progress.bookId,
						progress.pageIndex,
						undefined,
						progress.updatedAt
							? new Date(progress.updatedAt)
							: new Date(progress.timestamp),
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
	async saveProgress(progressData: SaveProgressDto): Promise<void> {
		const { chapterId } = progressData;

		// Adiciona à fila de pendentes em memória
		this.pendingChanges.set(chapterId, progressData);
		this.updateSyncStatus({ pendingChanges: this.pendingChanges.size });

		// Tenta sincronizar via HTTP imediatamente
		try {
			await this.syncViaHttp(progressData);
			this.pendingChanges.delete(chapterId);
			this.updateSyncStatus({
				pendingChanges: this.pendingChanges.size,
				lastSyncAt: new Date(),
			});
		} catch (_err) {
			logConnectionEvent(
				this.serviceName,
				'sync',
				'Falha no sync via HTTP. Background Sync agendado.',
				LogLevel.DEBUG,
			);

			// Só recorre ao Background Sync (IndexedDB + tag) quando o HTTP
			// imediato falha - offline, rede instável etc. Evita I/O extra
			// em toda gravação enquanto o usuário está online.
			const token = this.userTokenService.accessToken;
			if (token && this.isBrowser) {
				await this.localProgressService.enqueueSync({
					...progressData,
					timestamp: progressData.timestamp ?? Date.now(),
					accessToken: token,
				});

				this.backgroundSyncService
					.register('sync-reading-progress')
					.catch(() => {});
			}
		}
	}

	async getProgress(chapterId: string): Promise<ReadingProgress | undefined> {
		const localProgress =
			await this.localProgressService.getProgress(chapterId);

		if (!this.isBrowser || !this.userTokenService.hasValidAccessToken) {
			return localProgress;
		}

		try {
			const remote = await firstValueFrom(
				this.http
					.get<{ data: RemoteReadingProgress | null }>(
						`${this.baseUrl}/chapter/${chapterId}`,
					)
					.pipe(map((res) => res.data)),
			);

			if (
				!remote ||
				(localProgress && localProgress.pageIndex >= remote.pageIndex)
			) {
				return localProgress;
			}

			await this.localProgressService.saveProgress(
				remote.chapterId,
				remote.bookId,
				remote.pageIndex,
				undefined,
				remote.updatedAt
					? new Date(remote.updatedAt)
					: new Date(remote.timestamp),
			);
			return this.localProgressService.getProgress(chapterId);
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

	async syncPendingChanges(): Promise<void> {
		if (this.pendingChanges.size === 0) return;

		const pendingArray = Array.from(this.pendingChanges.values());

		for (const progress of pendingArray) {
			try {
				await this.syncViaHttp(progress);
				this.pendingChanges.delete(progress.chapterId);
			} catch (error) {
				logWebSocketError(
					this.serviceName,
					error,
					`Erro ao sincronizar ${progress.chapterId}`,
				);
			}
		}

		this.updateSyncStatus({ pendingChanges: this.pendingChanges.size });
	}

	private static readonly NON_RETRYABLE_READ_MARK_STATUSES = new Set([
		400, 403, 404, 422,
	]);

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

		if (this.networkStatusService.isOffline()) {
			await this.localProgressService.enqueuePendingReadMark(chapterId);
			return;
		}

		try {
			await firstValueFrom(this.chapterService.markAsRead(chapterId));
		} catch (error) {
			if (
				error instanceof HttpErrorResponse &&
				ReadingProgressSyncService.NON_RETRYABLE_READ_MARK_STATUSES.has(
					error.status,
				)
			) {
				console.warn(
					`Descartando markAsRead para ${chapterId} (status ${error.status})`,
					error,
				);
				return;
			}
			await this.localProgressService.enqueuePendingReadMark(chapterId);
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

	async uploadProgress(progress: SaveProgressDto[]): Promise<void> {
		if (progress.length === 0) return;

		try {
			await this.syncBulkViaHttp(progress);
			for (const item of progress) {
				this.pendingChanges.delete(item.chapterId);
			}
			this.updateSyncStatus({
				pendingChanges: this.pendingChanges.size,
				lastSyncAt: new Date(),
			});
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Erro ao sincronizar progresso em lote',
			);
			throw error;
		}
	}

	private async syncBulkViaHttp(
		progress: SaveProgressDto[],
	): Promise<SyncResponse> {
		const sanitizedProgress = progress.map((p) => {
			const { timestamp, ...rest } = p as unknown as Record<
				string,
				unknown
			>;
			return rest;
		});

		const dto: SyncReadingProgressDto = {
			progress: sanitizedProgress as unknown as SaveProgressDto[],
			lastSyncAt: this._syncStatus().lastSyncAt || undefined,
		};

		try {
			const response = await firstValueFrom(
				this.http
					.post<{ data: SyncResponse }>(`${this.baseUrl}/sync`, dto)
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

	private async syncViaHttp(progress: SaveProgressDto): Promise<void> {
		const payload = {
			chapterId: progress.chapterId,
			bookId: progress.bookId,
			pageIndex: progress.pageIndex,
			totalPages: progress.totalPages,
			completed: progress.completed,
		};

		try {
			await firstValueFrom(
				this.http
					.post<{ data: RemoteReadingProgress }>(
						this.baseUrl,
						payload,
						{ keepalive: true },
					)
					.pipe(map((res) => res.data)),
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
			throw error;
		}
	}

	private async syncAllViaHttp(): Promise<void> {
		try {
			const remoteProgress = await firstValueFrom(
				this.http
					.get<{ data: RemoteReadingProgress[] }>(this.baseUrl)
					.pipe(map((res) => res.data)),
			);

			for (const progress of remoteProgress) {
				const localProgress =
					await this.localProgressService.getProgress(
						progress.chapterId,
					);

				if (
					!localProgress ||
					progress.pageIndex > localProgress.pageIndex
				) {
					await this.localProgressService.saveProgress(
						progress.chapterId,
						progress.bookId,
						progress.pageIndex,
						undefined,
						progress.updatedAt
							? new Date(progress.updatedAt)
							: new Date(progress.timestamp),
					);
				}
			}

			this.updateSyncStatus({ lastSyncAt: new Date() });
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
		this._syncStatus.update((state) => {
			if (partial.lastSyncAt && this.dbPromise) {
				this.dbPromise.then((db) => {
					db.put(
						'keyval',
						partial.lastSyncAt?.toISOString(),
						'last_sync_at',
					).catch((e) => {
						console.error('Failed to save last_sync_at to IDB', e);
					});
				});
			}
			return {
				...state,
				...partial,
			};
		});
	}
}
