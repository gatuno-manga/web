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
	BookProgressDeletedEvent,
	SaveProgressDto,
	ServerProgress,
	SyncReadingProgressDto,
	SyncReadingProgressResult,
} from '@models/reading-progress-events.model';
import { buildApiUrl } from '@shared/utils/api-url.utils';
import {
	LogLevel,
	logConnectionEvent,
	logWebSocketError,
} from '@shared/utils/websocket-logger.utils';
import { IDBPDatabase, openDB } from 'idb';
import { firstValueFrom, from, merge, of, Subject, Subscription } from 'rxjs';
import { concatMap, map, timeout } from 'rxjs/operators';
import { BatchReadResult, ChapterService } from './chapter.service';
import {
	PreparedSend,
	ReadingProgress,
	ReadingProgressService,
} from './reading-progress.service';

export interface SyncStatus {
	connected: boolean;
	syncing: boolean;
	pendingChanges: number;
}

/**
 * O que fazer quando o servidor tem uma versão que este envio não conhecia:
 * quem está lendo agora vale mais; o que ficou na fila cede ao servidor, a não
 * ser que ele tenha só um envio anterior deste navegador. `stop` é o segundo
 * envio, que não se repete.
 */
type ConflictPolicy = 'resend' | 'follow-server' | 'stop';

interface OpenedProgress {
	progress: ReadingProgress | undefined;
	isKnown: boolean;
}

interface PreparedItem {
	item: SaveProgressDto;
	prepared: PreparedSend;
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
	private errorSubject = new Subject<{ message: string }>();

	// Observables públicos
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
	 * Cursor devolvido pela última sincronização em lote. A lista completa não o
	 * avança: ela não traz os apagados, que assim nunca seriam recebidos.
	 */
	private async readCursor(userId: string): Promise<Date | undefined> {
		try {
			const db = await this.dbPromise;
			return await db?.get('keyval', this.cursorKey(userId));
		} catch (e) {
			console.error('Failed to load the progress cursor from IDB', e);
			return undefined;
		}
	}

	private async writeCursor(userId: string, cursor: Date): Promise<void> {
		try {
			const db = await this.dbPromise;
			await db?.put('keyval', cursor, this.cursorKey(userId));
		} catch (e) {
			console.error('Failed to save the progress cursor to IDB', e);
		}
	}

	private cursorKey(userId: string): string {
		return `progress_cursor_${userId}`;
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

		this.mqttSubscription = merge(
			this.mqttService.progressSynced$.pipe(
				map((row) => ({ row, userId: this.liveUserId() })),
				concatMap(({ row, userId }) => this.followLiveRow(row, userId)),
			),
			this.mqttService.progressDeleted$.pipe(
				map((event) => ({ event, userId: this.liveUserId() })),
				concatMap(({ event: { chapterId, updatedAt }, userId }) =>
					this.followLiveRow(
						{
							chapterId,
							bookId: '',
							pageIndex: 0,
							updatedAt,
							deleted: true,
						},
						userId,
					),
				),
			),
			this.mqttService.bookProgressDeleted$.pipe(
				map((event) => ({ event, userId: this.liveUserId() })),
				concatMap(({ event, userId }) =>
					this.followBookDeletion(event, userId),
				),
			),
		).subscribe();
	}

	/** Dono de uma mensagem ao vivo, lido na chegada e não na sua vez. */
	private liveUserId(): string {
		return this.localProgressService.getCurrentUserId();
	}

	private async followLiveRow(
		row: ServerProgress,
		userId: string,
	): Promise<void> {
		try {
			await this.localProgressService.storeServerProgress(row, userId);
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Falha ao gravar o progresso recebido via MQTT',
			);
		}
	}

	private async followBookDeletion(
		{ bookId, updatedAt }: BookProgressDeletedEvent,
		userId: string,
	): Promise<void> {
		const rows = await this.localProgressService.getAllProgress(userId);
		for (const row of rows.filter((item) => item.bookId === bookId)) {
			await this.followLiveRow(
				{ ...row, updatedAt, deleted: true },
				userId,
			);
		}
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
	 * Envia um progresso que o chamador já gravou localmente.
	 * @param isPageLeaving nada pode ser aguardado antes do POST: ao fechar a
	 * aba, só o trecho síncrono roda.
	 */
	async saveProgress(
		progress: SaveProgressDto,
		isPageLeaving = false,
	): Promise<void> {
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
			await this.syncViaHttp(
				progressData,
				userId,
				'resend',
				isPageLeaving,
			);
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
		this.localProgressService.setOpening(
			chapterId,
			userId,
			undefined,
			false,
		);
		const { progress, isKnown } = this.canSyncAuthenticated()
			? await this.openWithServer(chapterId, userId)
			: await this.openWithoutServer(chapterId, userId);
		this.localProgressService.setOpening(
			chapterId,
			userId,
			progress?.pageIndex,
			isKnown,
		);
		return progress;
	}

	private openWithServer(
		chapterId: string,
		userId: string,
	): Promise<OpenedProgress> {
		// Desistir de esperar não cancela o pedido: ele pode ser o que renova o
		// token para toda a aba, e a resposta ainda serve à próxima abertura.
		return firstValueFrom(
			from(this.fetchProgress(chapterId, userId)).pipe(
				timeout({
					first: this.OPENING_WAIT_MS,
					with: () => this.openWithoutServer(chapterId, userId),
				}),
				// A leitura local também pode não responder.
				timeout({
					first: this.OPENING_WAIT_MS + 1_000,
					with: () => of({ progress: undefined, isKnown: false }),
				}),
			),
		);
	}

	private async openWithoutServer(
		chapterId: string,
		userId: string,
	): Promise<OpenedProgress> {
		return {
			progress: await this.localProgressService.getProgress(
				chapterId,
				userId,
			),
			isKnown: false,
		};
	}

	private async fetchProgress(
		chapterId: string,
		userId: string,
	): Promise<OpenedProgress> {
		try {
			this.assertCurrentAccount(userId);
			const remote = await firstValueFrom(
				this.http
					.get<{ data: ServerProgress | null }>(
						`${this.baseUrl}/chapter/${chapterId}`,
					)
					.pipe(map((res) => res.data)),
			);
			this.assertCurrentAccount(userId);

			const progress = remote
				? await this.localProgressService.storeServerProgress(
						remote,
						userId,
						undefined,
						'opening',
					)
				: await this.localProgressService.getProgress(
						chapterId,
						userId,
					);
			return { progress, isKnown: true };
		} catch (error) {
			logWebSocketError(
				this.serviceName,
				error,
				'Falha ao obter progresso do servidor, usando cache local',
			);
			return this.openWithoutServer(chapterId, userId);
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
				await this.syncViaHttp(progress, userId, 'follow-server');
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
			const lastSyncAt = await this.readCursor(userId);
			let cursor = lastSyncAt;
			for (let i = 0; i < progress.length; i += this.MAX_BULK_ROWS) {
				const batch = await this.prepareBatch(
					progress.slice(i, i + this.MAX_BULK_ROWS),
					userId,
				);
				if (batch.length === 0) continue;
				const result = await this.syncBulkViaHttp(
					batch,
					lastSyncAt,
					userId,
				);
				await this.followBulkResult(batch, result, userId);
				for (const { item } of batch) {
					this.pendingChanges.delete(item.chapterId);
				}
				if (result.cursor) cursor = new Date(result.cursor);
			}
			if (cursor) await this.writeCursor(userId, cursor);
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

	private async prepareBatch(
		progress: SaveProgressDto[],
		userId: string,
	): Promise<PreparedItem[]> {
		const batch = await Promise.all(
			progress.map(async (item) => ({
				item,
				prepared: await this.prepareSend(item, userId),
			})),
		);
		return batch.filter((row): row is PreparedItem => !!row.prepared);
	}

	/**
	 * Num conflito também vale a linha do servidor; o que se baseava num envio
	 * daqui sem resposta fica pendente para `syncPendingChanges`.
	 */
	private async followBulkResult(
		sent: PreparedItem[],
		{ synced, results }: SyncReadingProgressResult,
		userId: string,
	): Promise<void> {
		for (const { index, status, reason, progress } of results) {
			const { item, prepared } = sent[index];
			const isConflict = status === 'conflict';
			if (progress && isConflict && this.isOwnSave(progress, prepared)) {
				await this.localProgressService.storeStamp(
					item.chapterId,
					new Date(progress.updatedAt),
					item.pageIndex,
					userId,
				);
			} else if (progress) {
				await this.localProgressService.storeServerProgress(
					progress,
					userId,
					item,
					isConflict ? 'conflict' : undefined,
				);
			} else if (reason === 'chapter_not_found') {
				await this.localProgressService.dropProgress(
					item.chapterId,
					item,
					userId,
				);
			} else {
				await this.localProgressService.markRefused(
					item.chapterId,
					item,
					userId,
				);
			}
		}
		for (const row of synced) {
			await this.localProgressService.storeServerProgress(row, userId);
		}
	}

	/** A conta pode mudar entre a leitura do progresso e o envio. */
	private assertCurrentAccount(userId: string): void {
		if (this.userTokenService.userIdSignal() !== userId) {
			throw new Error('O progresso é de outra conta');
		}
	}

	private prepareSend(
		progress: SaveProgressDto,
		userId: string,
	): Promise<PreparedSend | undefined> {
		return this.localProgressService.prepareSend(
			progress.chapterId,
			progress,
			userId,
		);
	}

	/** Outro aparelho parado na mesma página não se distingue de um envio daqui. */
	private isOwnSave(
		serverRow: ServerProgress,
		prepared: PreparedSend | undefined,
	): boolean {
		return (
			!serverRow.deleted &&
			!!prepared?.unansweredPages.includes(serverRow.pageIndex)
		);
	}

	private async syncBulkViaHttp(
		batch: PreparedItem[],
		lastSyncAt: Date | undefined,
		userId: string,
	): Promise<SyncReadingProgressResult> {
		const sanitizedProgress = batch.map(
			({ item: { timestamp, ...rest }, prepared }) => ({
				...rest,
				baseUpdatedAt: prepared.stamp,
			}),
		);

		this.assertCurrentAccount(userId);
		const dto: SyncReadingProgressDto = {
			progress: sanitizedProgress,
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
				`${batch.length} itens sincronizados em lote via HTTP`,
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

	/**
	 * Envia um progresso baseado na última versão do servidor que este navegador
	 * conhece. Os envios de um capítulo vão um por vez entre abas e Service
	 * Worker, para que cada um parta da resposta do anterior.
	 */
	private async syncViaHttp(
		progress: SaveProgressDto,
		userId: string,
		onConflict: ConflictPolicy,
		isPageLeaving = false,
	): Promise<void> {
		const { chapterId } = progress;
		if (
			isPageLeaving &&
			this.localProgressService.canSendOnLeaving(
				chapterId,
				progress,
				userId,
			)
		) {
			const prepared = this.prepareSend(progress, userId);
			return this.postProgress(
				progress,
				userId,
				this.localProgressService.getKnownStamp(chapterId, userId),
				prepared,
				onConflict,
			);
		}

		const send = async () => {
			// Uma página mais nova pode ter ido durante a espera; esta, com a
			// versão que ela criou, seria aceita e desfaria a leitura.
			const prepared = await this.prepareSend(progress, userId);
			if (!prepared) return;
			return this.postProgress(
				progress,
				userId,
				prepared.stamp,
				prepared,
				onConflict,
			);
		};
		// navigator.locks só existe em contexto seguro (HTTPS ou localhost). Sem
		// ele, dois envios simultâneos se resolvem como um conflito qualquer.
		await (navigator.locks
			? navigator.locks.request(
					`gatuno-progress-${userId}_${chapterId}`,
					send,
				)
			: send());
	}

	private async postProgress(
		progress: SaveProgressDto,
		userId: string,
		baseUpdatedAt: Date | undefined,
		prepared: PreparedSend | Promise<PreparedSend | undefined>,
		onConflict: ConflictPolicy,
	): Promise<void> {
		this.assertCurrentAccount(userId);

		const { chapterId } = progress;
		const payload = {
			chapterId,
			bookId: progress.bookId,
			pageIndex: progress.pageIndex,
			totalPages: progress.totalPages,
			completed: progress.completed,
			baseUpdatedAt,
		};

		let serverRow: ServerProgress;
		let isConflict = false;
		try {
			serverRow = await firstValueFrom(
				this.http
					.post<{ data: ServerProgress }>(this.baseUrl, payload, {
						keepalive: true,
					})
					.pipe(map((res) => res.data)),
			);
		} catch (error) {
			const status =
				error instanceof HttpErrorResponse ? error.status : undefined;
			const conflictingRow: ServerProgress | undefined =
				status === 409
					? (error as HttpErrorResponse).error?.data
					: undefined;
			if (!conflictingRow) {
				logWebSocketError(
					this.serviceName,
					error,
					'Erro ao sincronizar via HTTP',
				);
				if (status === 404) {
					await this.localProgressService.dropProgress(
						chapterId,
						progress,
						userId,
					);
				} else if (this.isRefused(error)) {
					await this.localProgressService.markRefused(
						chapterId,
						progress,
						userId,
					);
				}
				throw error;
			}

			const known = await prepared;
			const isWorthResending =
				this.isOwnSave(conflictingRow, known) ||
				(onConflict === 'resend' && known?.isPositionKnown);
			if (onConflict !== 'stop' && isWorthResending) {
				await this.localProgressService.storeStamp(
					chapterId,
					new Date(conflictingRow.updatedAt),
					progress.pageIndex,
					userId,
				);
				const again = await this.prepareSend(progress, userId);
				// Uma página mais nova já foi gravada, e tem o seu próprio envio.
				if (!again) return;
				return this.postProgress(
					progress,
					userId,
					again.stamp,
					again,
					'stop',
				);
			}
			serverRow = conflictingRow;
			isConflict = true;
		}

		await this.localProgressService.storeServerProgress(
			serverRow,
			userId,
			progress,
			isConflict ? 'conflict' : undefined,
		);
		logConnectionEvent(
			this.serviceName,
			'event',
			`Progresso sincronizado via HTTP: ${chapterId}`,
			LogLevel.DEBUG,
		);
	}

	private async syncAllViaHttp(): Promise<void> {
		const userId = this.localProgressService.getCurrentUserId();
		try {
			this.assertCurrentAccount(userId);
			const remoteProgress = await firstValueFrom(
				this.http
					.get<{ data: ServerProgress[] }>(this.baseUrl)
					.pipe(map((res) => res.data)),
			);

			for (const progress of remoteProgress) {
				await this.localProgressService.storeServerProgress(
					progress,
					userId,
				);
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
