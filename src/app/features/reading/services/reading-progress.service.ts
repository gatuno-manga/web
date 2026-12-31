import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, inject, PLATFORM_ID } from '@angular/core';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import {
	SaveProgressDto,
	ServerProgress,
} from '@models/reading-progress-events.model';
import { jwtDecode } from 'jwt-decode';

export interface ReadingProgress {
	id: string; // Chave composta: `${userId}_${chapterId}`
	chapterId: string;
	bookId: string;
	userId: string; // 'guest' para usuários não logados
	pageIndex: number;
	updatedAt: Date;
	/**
	 * Data do servidor para a versão gravada aqui. `null` é um progresso ainda
	 * não aceito pelo servidor; ausente, um registro anterior a este campo.
	 */
	syncedAt?: Date | null;
	/** Recusado pelo servidor: só é reenviado em outra sessão. */
	refused?: boolean;
	totalPages?: number;
	completed?: boolean;
	/**
	 * Páginas enviadas daqui sem resposta. O servidor pode ter aceitado uma
	 * delas, e um conflito com ela não é outro aparelho.
	 */
	unansweredPages?: number[];
}

export interface SyncQueueItem {
	chapterId: string;
	bookId: string;
	pageIndex: number;
	timestamp: number;
	totalPages?: number;
	completed?: boolean;
	/** Ausente depois que o usuário saiu: só a página pode enviar. */
	accessToken?: string;
	/** Ausentes nos itens enfileirados por uma versão anterior do site. */
	userId?: string;
	csrfToken?: string;
	url?: string;
}

export interface PendingReadMark {
	id: string; // Chave composta: `${userId}_${chapterId}`
	userId: string;
	chapterId: string;
	createdAt: number;
}

interface ProgressStamp {
	id: string; // Chave composta: `${userId}_${chapterId}`
	updatedAt: Date;
}

/** Um progresso exato. A hora sozinha não serve: o relógio pode voltar. */
export type SavedVersion = Pick<
	SaveProgressDto,
	'pageIndex' | 'timestamp' | 'completed'
>;

type ProgressDetails = Pick<ReadingProgress, 'totalPages' | 'completed'>;

/** O que se sabia do capítulo logo antes de um envio. */
export interface PreparedSend {
	stamp?: Date;
	unansweredPages: number[];
	/** Se quem lê partiu da posição que o servidor tinha. */
	isPositionKnown: boolean;
}

/**
 * De onde veio uma linha do servidor que não aceita um envio daqui: a resposta de
 * um conflito, ou a posição pedida para abrir o capítulo.
 */
type ServerRowOrigin = 'conflict' | 'opening';

type ProgressUpdate = (
	local: ReadingProgress | undefined,
	stamp: Date | undefined,
	key: { id: string; userId: string },
) => { local?: ReadingProgress; stamp?: Date };

const GUEST_USER_ID = 'guest';

@Injectable({
	providedIn: 'root',
})
export class ReadingProgressService {
	private dbName = 'gatuno_db';
	private storeName = 'reading_progress';
	private syncStoreName = 'sync_queue';
	private pendingReadMarksStoreName = 'pending_read_marks';
	private dbPromise: Promise<IDBDatabase> | null = null;
	private isBrowser: boolean;
	private stampStoreName = 'progress_stamps';
	private currentUserId: string = GUEST_USER_ID;
	private networkStatus = inject(NetworkStatusService);
	/** O último resultado de cada gravação, que vale se o armazenamento falha. */
	private lastResults = new Map<string, ReturnType<ProgressUpdate>>();
	private refusedInThisSession = new Set<string>();
	/**
	 * O que esta aba sabe de cada capítulo que abriu nesta conta: se partiu da
	 * posição do servidor e as páginas que ela mesma mostrou ou gravou.
	 */
	private openings = new Map<
		string,
		{ isKnown: boolean; pages: Set<number> }
	>();

	constructor(@Inject(PLATFORM_ID) platformId: object) {
		this.isBrowser = isPlatformBrowser(platformId);
		if (this.isBrowser) {
			this.dbPromise = this.initDB();
			// Cada uso trata a falha; sem armazenamento ainda se lê com rede.
			this.dbPromise.catch(() => {});
		}
	}

	/**
	 * Define o usuário atual para o serviço
	 * Usado quando o usuário faz login/logout
	 */
	setCurrentUser(userId: string | null): void {
		const nextUserId = userId || GUEST_USER_ID;
		if (nextUserId !== this.currentUserId) this.openings.clear();
		this.currentUserId = nextUserId;
		this.refusedInThisSession.clear();
		console.log(`👤 Usuário de leitura definido: ${this.currentUserId}`);
	}

	/**
	 * Retorna o ID do usuário atual
	 */
	getCurrentUserId(): string {
		return this.currentUserId;
	}

	/**
	 * Verifica se o usuário atual é guest
	 */
	isGuestUser(): boolean {
		return this.currentUserId === GUEST_USER_ID;
	}

	private initDB(): Promise<IDBDatabase> {
		return new Promise((resolve, reject) => {
			if (!this.isBrowser) {
				return reject('Not in browser');
			}
			// Incrementar a versão para forçar o upgrade (v5 para progress_stamps)
			const request = indexedDB.open(this.dbName, 5);

			request.onerror = (event) => {
				console.error('Erro ao abrir IndexedDB:', event);
				reject(event);
			};

			// Uma aba com a versão anterior do site impede o upgrade até fechar.
			request.onblocked = () =>
				reject(new Error('IndexedDB em uso por outra aba'));

			request.onsuccess = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;
				this.dbPromise = Promise.resolve(db);
				resolve(db);
			};

			request.onupgradeneeded = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;

				// Store de progresso de leitura
				if (!db.objectStoreNames.contains(this.storeName)) {
					const store = db.createObjectStore(this.storeName, {
						keyPath: 'id',
					});
					store.createIndex('userId', 'userId', { unique: false });
					store.createIndex('chapterId', 'chapterId', {
						unique: false,
					});
				}

				// Nova store de fila de sincronização (background sync)
				if (!db.objectStoreNames.contains(this.syncStoreName)) {
					db.createObjectStore(this.syncStoreName, {
						keyPath: 'chapterId',
					});
				}

				// Versão do servidor de cada capítulo; continua depois que o
				// progresso é apagado, e o Service Worker também a lê.
				if (!db.objectStoreNames.contains(this.stampStoreName)) {
					db.createObjectStore(this.stampStoreName, {
						keyPath: 'id',
					});
				}

				// Store de marcações de capítulo lido pendentes (user-scoped)
				if (
					!db.objectStoreNames.contains(
						this.pendingReadMarksStoreName,
					)
				) {
					const readMarksStore = db.createObjectStore(
						this.pendingReadMarksStoreName,
						{ keyPath: 'id' },
					);
					readMarksStore.createIndex('userId', 'userId', {
						unique: false,
					});
				}
			};
		});
	}

	/**
	 * Gera a chave composta para o registro
	 */
	private generateKey(chapterId: string, userId?: string): string {
		return `${userId || this.currentUserId}_${chapterId}`;
	}

	async saveProgress(
		chapterId: string,
		bookId: string,
		pageIndex: number,
		userId?: string,
		updatedAt?: Date,
		details?: ProgressDetails,
	): Promise<void> {
		await this.updateProgress(chapterId, userId, (local, stamp, key) => {
			if (local && this.isBeforeUnseenPosition(local, pageIndex)) {
				return { local, stamp };
			}
			const opening = this.openings.get(key.id) ?? {
				isKnown: false,
				pages: new Set(),
			};
			opening.pages.add(pageIndex);
			this.openings.set(key.id, opening);

			const kept = this.keepUnsentDetails(local, details);
			// Ao fechar ou navegar, o envio sai e nada mais é gravado: a página
			// fica anotada desde já.
			const maySendOnLeaving =
				opening.isKnown && !this.networkStatus.isOffline();
			return {
				local: {
					...key,
					chapterId,
					bookId,
					pageIndex,
					updatedAt: updatedAt || new Date(),
					syncedAt: null,
					...kept,
					...(maySendOnLeaving && {
						unansweredPages: this.withPage(
							kept.unansweredPages,
							pageIndex,
						),
					}),
				},
				stamp,
			};
		});
	}

	/** Registra onde um capítulo abriu e se era a posição do servidor. */
	setOpening(
		chapterId: string,
		userId: string,
		pageIndex: number | undefined,
		isKnown: boolean,
	): void {
		// A conta mudou enquanto o capítulo abria.
		if (userId !== this.currentUserId) return;
		this.openings.set(this.generateKey(chapterId, userId), {
			isKnown,
			pages: new Set(pageIndex === undefined ? [] : [pageIndex]),
		});
	}

	/**
	 * Se este progresso pode sair sem esperar nada: quem lê partiu da posição do
	 * servidor, e a página já está anotada para ser reconhecida se a resposta se
	 * perder.
	 */
	canSendOnLeaving(
		chapterId: string,
		sent: SavedVersion,
		userId?: string,
	): boolean {
		const id = this.generateKey(chapterId, userId);
		const local = this.lastResults.get(id)?.local;
		const isMissingNote =
			!!local &&
			this.isSameVersion(local, sent) &&
			!local.unansweredPages?.includes(sent.pageIndex);
		return !!this.openings.get(id)?.isKnown && !isMissingNote;
	}

	/**
	 * Uma posição gravada que esta aba nunca mostrou, porque abriu sem o servidor
	 * ou antes do login. Até alcançá-la, o que está na tela não é leitura nova.
	 */
	private isBeforeUnseenPosition(
		local: ReadingProgress,
		pageIndex: number,
	): boolean {
		const opening = this.openings.get(local.id);
		return (
			local.userId !== GUEST_USER_ID &&
			!opening?.isKnown &&
			!opening?.pages.has(local.pageIndex) &&
			pageIndex < local.pageIndex
		);
	}

	/**
	 * Única entrada das linhas do servidor. A mais nova vale, mesmo com uma
	 * página menor, exceto sobre uma leitura ainda não enviada. Ao abrir, nem
	 * essa exceção vale para o que outro aparelho gravou: o envio pendente
	 * perderia o conflito logo depois, com a página antiga já na tela. Devolve o
	 * que valeu.
	 * @param sent progresso a que o servidor respondeu; se outro foi gravado
	 * durante o envio, ele continua pendente.
	 */
	async storeServerProgress(
		remote: ServerProgress,
		userId?: string,
		sent?: SavedVersion,
		origin?: ServerRowOrigin,
	): Promise<ReadingProgress | undefined> {
		const isAccepted = !!sent && !origin;
		const serverDate = new Date(remote.updatedAt);

		return this.updateProgress(
			remote.chapterId,
			userId,
			(local, stamp, key) => {
				// As mensagens ao vivo podem chegar depois de uma resposta mais nova.
				if (stamp && stamp > serverDate) return { local, stamp };

				const opening = this.openings.get(key.id);
				if (isAccepted && opening?.pages.has(sent.pageIndex)) {
					opening.isKnown = true;
				}
				if (
					local &&
					!this.isSettledBy(local, sent) &&
					this.isAheadOfServer(local, remote, stamp, origin)
				) {
					// Com a versão nova, o envio pendente passaria por cima de uma
					// página que quem lê aqui nunca viu, em vez de gerar um conflito.
					return isAccepted
						? {
								local: this.asBasedOnServer(
									local,
									sent.pageIndex,
								),
								stamp: serverDate,
							}
						: { local, stamp };
				}

				return {
					local: remote.deleted
						? undefined
						: {
								...key,
								chapterId: remote.chapterId,
								bookId: remote.bookId,
								pageIndex: remote.pageIndex,
								updatedAt: serverDate,
								syncedAt: serverDate,
							},
					stamp: serverDate,
				};
			},
			sent,
		);
	}

	/**
	 * Prepara o envio deste progresso, ou não devolve nada se ele já não é o
	 * gravado aqui à espera de envio.
	 */
	async prepareSend(
		chapterId: string,
		sent: SavedVersion,
		userId?: string,
	): Promise<PreparedSend | undefined> {
		let prepared: PreparedSend | undefined;
		await this.updateProgress(chapterId, userId, (local, stamp, { id }) => {
			if (local && (local.syncedAt || !this.isSameVersion(local, sent))) {
				return { local, stamp };
			}
			const unansweredPages = local?.unansweredPages ?? [];
			prepared = {
				stamp,
				unansweredPages,
				isPositionKnown: !!this.openings.get(id)?.isKnown,
			};
			return {
				local:
					// Sem rede o pedido não sai.
					local && !this.networkStatus.isOffline()
						? {
								...local,
								unansweredPages: this.withPage(
									unansweredPages,
									sent.pageIndex,
								),
							}
						: local,
				stamp,
			};
		});
		return prepared;
	}

	/** Passa a basear os próximos envios do capítulo nesta versão do servidor. */
	async storeStamp(
		chapterId: string,
		stamp: Date,
		answeredPage: number,
		userId?: string,
	): Promise<void> {
		await this.updateProgress(chapterId, userId, (local, known) =>
			// Uma resposta mais nova chegou antes desta.
			local?.syncedAt || (known && known > stamp)
				? { local, stamp: known }
				: {
						local:
							local && this.asBasedOnServer(local, answeredPage),
						stamp,
					},
		);
	}

	/** Versão do servidor já lida, para quando a página sai e nada pode esperar. */
	getKnownStamp(chapterId: string, userId?: string): Date | undefined {
		return this.lastResults.get(this.generateKey(chapterId, userId))?.stamp;
	}

	/** Guarda aqui um progresso que o servidor recusou e o tira da fila. */
	async markRefused(
		chapterId: string,
		sent: SavedVersion,
		userId?: string,
	): Promise<void> {
		const progress = await this.updateProgress(
			chapterId,
			userId,
			(local, stamp) => ({
				local:
					local && !local.syncedAt && this.isSameVersion(local, sent)
						? {
								...local,
								refused: true,
								unansweredPages: local.unansweredPages?.filter(
									(page) => page !== sent.pageIndex,
								),
							}
						: local,
				stamp,
			}),
			sent,
		);
		if (progress?.refused) {
			this.refusedInThisSession.add(this.versionKey(progress));
		}
	}

	/** Descarta um progresso cujo capítulo já não existe no servidor. */
	async dropProgress(
		chapterId: string,
		sent: SavedVersion,
		userId?: string,
	): Promise<void> {
		await this.updateProgress(
			chapterId,
			userId,
			(local, stamp) => ({
				local:
					local?.syncedAt ||
					(local && !this.isSameVersion(local, sent))
						? local
						: undefined,
				stamp,
			}),
			sent,
		);
	}

	/**
	 * Tudo o que o usuário leu neste navegador e o servidor ainda não aceitou.
	 * Vale sempre o progresso gravado; a fila só completa o que uma versão
	 * anterior do site deixou nela.
	 */
	async getUnsentProgress(userId: string): Promise<SaveProgressDto[]> {
		const rows = await this.getAllProgress(userId);
		const queue = (await this.getSyncQueue()).filter(
			(item) => this.ownerOf(item) === userId,
		);
		const queued = new Map(queue.map((item) => [item.chapterId, item]));

		const unsent = rows
			.filter(
				(row) =>
					!row.syncedAt &&
					!this.refusedInThisSession.has(this.versionKey(row)),
			)
			.map((row): SaveProgressDto => {
				const item = queued.get(row.chapterId);
				const samePage =
					item?.pageIndex === row.pageIndex ? item : undefined;
				return {
					chapterId: row.chapterId,
					bookId: row.bookId,
					pageIndex: Math.max(0, row.pageIndex),
					timestamp: new Date(row.updatedAt).getTime(),
					totalPages: row.totalPages ?? samePage?.totalPages,
					completed: row.completed ?? samePage?.completed,
				};
			});

		const stored = new Set(rows.map((row) => row.chapterId));
		return [
			...unsent,
			...queue
				.filter((item) => !stored.has(item.chapterId))
				.map((item) => ({
					chapterId: item.chapterId,
					bookId: item.bookId,
					pageIndex: item.pageIndex,
					timestamp: item.timestamp,
					totalPages: item.totalPages,
					completed: item.completed,
				})),
		];
	}

	private ownerOf(item: SyncQueueItem): string | undefined {
		if (item.userId) return item.userId;
		if (!item.accessToken) return undefined;
		try {
			return jwtDecode(item.accessToken).sub;
		} catch {
			return undefined;
		}
	}

	private versionKey({ id, updatedAt }: ReadingProgress): string {
		return `${id}@${new Date(updatedAt).getTime()}`;
	}

	private isSameVersion(
		local: ReadingProgress,
		version: SavedVersion | undefined,
	): boolean {
		return (
			local.pageIndex === version?.pageIndex &&
			new Date(local.updatedAt).getTime() === version.timestamp
		);
	}

	/** Uma resposta sobre a página não vale pela conclusão que ela não levou. */
	private isSettledBy(
		local: ReadingProgress,
		sent: SavedVersion | undefined,
	): boolean {
		return (
			this.isSameVersion(local, sent) &&
			(!local.completed || !!sent?.completed)
		);
	}

	/** Voltar páginas não desfaz uma conclusão que o servidor ainda não sabe. */
	private keepUnsentDetails(
		local: ReadingProgress | undefined,
		details: ProgressDetails | undefined,
	): Partial<ReadingProgress> {
		const unsent = local?.syncedAt ? undefined : local;
		return {
			totalPages: details?.totalPages ?? unsent?.totalPages,
			completed: details?.completed ?? unsent?.completed,
			unansweredPages: unsent?.unansweredPages,
		};
	}

	/**
	 * O progresso gravado depois que o servidor respondeu ao envio de outra
	 * página. A resposta decide essa página e as anotadas antes dela; uma virada
	 * depois pode ter saído, ou sair a qualquer momento ao fechar.
	 */
	private asBasedOnServer(
		local: ReadingProgress,
		answeredPage: number,
	): ReadingProgress {
		const pages = local.unansweredPages ?? [];
		const later = pages.slice(pages.indexOf(answeredPage) + 1);
		return {
			...local,
			unansweredPages: this.networkStatus.isOffline()
				? later
				: this.withPage(later, local.pageIndex),
		};
	}

	/**
	 * Anota uma página no fim da lista. Uma repetida fica no primeiro e no último
	 * lugar em que saiu: a resposta pode ser de qualquer dos dois envios.
	 */
	private withPage(pages: number[] = [], pageIndex: number): number[] {
		const last = pages.lastIndexOf(pageIndex);
		if (last >= 0 && last === pages.length - 1) return pages;
		const isRepeated = pages.indexOf(pageIndex) !== last;
		return [
			...pages.filter((_, index) => !isRepeated || index !== last),
			pageIndex,
		];
	}

	private isAwaitingSend(local: ReadingProgress): boolean {
		return !local.syncedAt && !local.refused;
	}

	/** Uma resposta do servidor pode chegar depois de outra mais nova. */
	private isAheadOfServer(
		local: ReadingProgress,
		remote: ServerProgress,
		stamp: Date | undefined,
		origin: ServerRowOrigin | undefined,
	): boolean {
		const serverDate = new Date(remote.updatedAt);
		const isOwnPage =
			!remote.deleted &&
			!!local.unansweredPages?.includes(remote.pageIndex);
		if (local.syncedAt === null && !local.refused) {
			const isBasedOnRemote = stamp?.getTime() === serverDate.getTime();
			return origin !== 'opening' || isOwnPage || isBasedOnRemote;
		}
		// A página recusada foi lida sobre essa mesma versão, então vale mais.
		if (local.refused) return !!stamp && stamp >= serverDate;
		const knownVersion = local.syncedAt ?? stamp ?? local.updatedAt;
		return new Date(knownVersion) > serverDate;
	}

	/**
	 * Toda gravação de um progresso passa por aqui. Lê e grava na mesma
	 * transação, para não desfazer uma página virada no meio, e só deixa na
	 * fila o que ainda espera envio. Sem armazenamento, vale o que esta aba tem
	 * na memória: basta para continuar lendo com rede.
	 */
	private async updateProgress(
		chapterId: string,
		userId: string | undefined,
		update: ProgressUpdate,
		sent?: SavedVersion,
	): Promise<ReadingProgress | undefined> {
		if (!this.isBrowser || !this.dbPromise) return undefined;

		const targetUserId = userId || this.currentUserId;
		const key = {
			id: this.generateKey(chapterId, targetUserId),
			userId: targetUserId,
		};
		let result: ReturnType<ProgressUpdate>;
		try {
			result = await this.storeUpdate(chapterId, key, update, sent);
		} catch (error) {
			console.error('Erro ao gravar progresso de leitura:', error);
			const last = this.lastResults.get(key.id);
			result = update(last?.local, last?.stamp, key);
		}
		this.lastResults.set(key.id, result);
		return result.local;
	}

	private async storeUpdate(
		chapterId: string,
		key: { id: string; userId: string },
		update: ProgressUpdate,
		sent: SavedVersion | undefined,
	): Promise<ReturnType<ProgressUpdate>> {
		const { id, userId } = key;
		const db = await this.dbPromise;
		if (!db) return {};
		const transaction = db.transaction(
			[this.storeName, this.stampStoreName, this.syncStoreName],
			'readwrite',
		);
		const rows = transaction.objectStore(this.storeName);
		const queue = transaction.objectStore(this.syncStoreName);
		const stamps = transaction.objectStore(this.stampStoreName);
		const row = rows.get(id);
		const stored = stamps.get(id);
		const queued = queue.get(chapterId);
		let result: ReturnType<ProgressUpdate> = {};
		queued.onsuccess = () => {
			const local = row.result as ReadingProgress | undefined;
			const stamp = (stored.result as ProgressStamp | undefined)
				?.updatedAt;
			result = update(local, stamp, key);

			if (!result.local) rows.delete(id);
			else if (result.local !== local) rows.put(result.local);

			if (result.stamp && result.stamp !== stamp) {
				stamps.put({
					id,
					updatedAt: result.stamp,
				} satisfies ProgressStamp);
			}

			const item = queued.result as SyncQueueItem | undefined;
			if (!item || this.ownerOf(item) !== userId) return;
			const isSettled = result.local
				? !this.isAwaitingSend(result.local)
				: !!local || item.timestamp === sent?.timestamp;
			if (isSettled) queue.delete(chapterId);
		};
		await this.awaitWriteTransaction(transaction);
		return result;
	}

	/**
	 * Adiciona um item à fila de sincronização em background
	 */
	async enqueueSync(item: SyncQueueItem): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.syncStoreName],
					'readwrite',
				);
				const store = transaction.objectStore(this.syncStoreName);
				const request = store.put(item);
				request.onsuccess = () => resolve();
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao enfileirar sincronização:', error);
		}
	}

	/**
	 * Obtém todos os itens da fila de sincronização
	 */
	async getSyncQueue(): Promise<SyncQueueItem[]> {
		if (!this.isBrowser || !this.dbPromise) return [];

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.syncStoreName],
					'readonly',
				);
				const store = transaction.objectStore(this.syncStoreName);
				const request = store.getAll();
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao recuperar fila de sincronização:', error);
			return [];
		}
	}

	/** O progresso continua na fila, em nome de quem leu. */
	async removeTokensFromQueue(): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		try {
			const db = await this.dbPromise;
			const transaction = db.transaction(
				[this.syncStoreName],
				'readwrite',
			);
			const store = transaction.objectStore(this.syncStoreName);
			const request = store.getAll();
			request.onsuccess = () => {
				for (const item of request.result as SyncQueueItem[]) {
					const { accessToken, csrfToken, ...progress } = item;
					store.put({ ...progress, userId: this.ownerOf(item) });
				}
			};
			await this.awaitWriteTransaction(transaction);
		} catch (error) {
			console.error('Erro ao remover tokens da fila:', error);
		}
	}

	/**
	 * Remove um item da fila de sincronização
	 */
	async removeFromSyncQueue(chapterId: string): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.syncStoreName],
					'readwrite',
				);
				const store = transaction.objectStore(this.syncStoreName);
				const request = store.delete(chapterId);
				request.onsuccess = () => resolve();
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao remover da fila de sincronização:', error);
		}
	}

	async getProgress(
		chapterId: string,
		userId?: string,
	): Promise<ReadingProgress | undefined> {
		if (!this.isBrowser || !this.dbPromise) return undefined;

		const targetUserId = userId || this.currentUserId;
		const key = this.generateKey(chapterId, targetUserId);

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.storeName],
					'readonly',
				);
				const store = transaction.objectStore(this.storeName);
				const request = store.get(key);

				request.onsuccess = () => {
					resolve(request.result as ReadingProgress);
				};
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao recuperar progresso de leitura:', error);
			return undefined;
		}
	}

	async deleteProgress(chapterId: string, userId?: string): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		const targetUserId = userId || this.currentUserId;
		const key = this.generateKey(chapterId, targetUserId);

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.storeName],
					'readwrite',
				);
				const store = transaction.objectStore(this.storeName);
				const request = store.delete(key);

				request.onsuccess = () => resolve();
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao deletar progresso:', error);
		}
	}

	/**
	 * Obtém todos os progressos de leitura do usuário atual
	 * Usado para sincronizar com o servidor quando o usuário faz login
	 */
	async getAllProgress(userId?: string): Promise<ReadingProgress[]> {
		if (!this.isBrowser || !this.dbPromise) return [];

		const targetUserId = userId || this.currentUserId;

		try {
			const db = await this.dbPromise;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.storeName],
					'readonly',
				);
				const store = transaction.objectStore(this.storeName);
				const index = store.index('userId');
				const request = index.getAll(targetUserId);

				request.onsuccess = () => {
					resolve(request.result as ReadingProgress[]);
				};
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao recuperar todos os progressos:', error);
			return [];
		}
	}

	/**
	 * Obtém os progressos do usuário guest (para migrar após login)
	 */
	async getGuestProgress(): Promise<ReadingProgress[]> {
		return this.getAllProgress(GUEST_USER_ID);
	}

	/**
	 * Migra os progressos do guest para o usuário logado
	 * Nunca substitui um capítulo que a conta já tem
	 */
	async migrateGuestProgressToUser(userId: string): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		const guestProgress = await this.getGuestProgress();

		if (guestProgress.length === 0) {
			console.log('📭 Nenhum progresso guest para migrar');
			return;
		}

		console.log(
			`🔄 Migrando ${guestProgress.length} progressos do guest para usuário ${userId}...`,
		);

		for (const progress of guestProgress) {
			// Verifica se o usuário já tem progresso para este capítulo
			const userProgress = await this.getProgress(
				progress.chapterId,
				userId,
			);

			if (!userProgress) {
				await this.saveProgress(
					progress.chapterId,
					progress.bookId,
					progress.pageIndex,
					userId,
					undefined,
					progress,
				);
				console.log(
					`✅ Migrado: ${progress.chapterId} (página ${progress.pageIndex})`,
				);
			}

			// Remove o progresso guest após migrar
			await this.deleteProgress(progress.chapterId, GUEST_USER_ID);
		}

		console.log('✅ Migração de progressos guest concluída');
	}

	/**
	 * Obtém o último progresso de leitura para um livro específico
	 * Retorna o progresso mais recente (último capítulo lido)
	 */
	async getLastProgressForBook(
		bookId: string,
		userId?: string,
	): Promise<ReadingProgress | undefined> {
		if (!this.isBrowser || !this.dbPromise) return undefined;

		const targetUserId = userId || this.currentUserId;

		try {
			const allProgress = await this.getAllProgress(targetUserId);
			const bookProgress = allProgress.filter((p) => p.bookId === bookId);

			if (bookProgress.length === 0) return undefined;

			// Retorna o progresso mais recente
			return bookProgress.reduce((latest, current) => {
				return new Date(current.updatedAt) > new Date(latest.updatedAt)
					? current
					: latest;
			});
		} catch (error) {
			console.error('Erro ao obter último progresso do livro:', error);
			return undefined;
		}
	}

	/**
	 * Limpa os progressos que já foram sincronizados
	 */
	async clearSyncedProgress(
		chapterIds: string[],
		userId?: string,
	): Promise<void> {
		if (!this.isBrowser || !this.dbPromise || chapterIds.length === 0)
			return;

		const targetUserId = userId || this.currentUserId;

		try {
			const db = await this.dbPromise;
			const transaction = db.transaction([this.storeName], 'readwrite');
			const store = transaction.objectStore(this.storeName);

			for (const chapterId of chapterIds) {
				const key = this.generateKey(chapterId, targetUserId);
				store.delete(key);
			}

			return new Promise((resolve, reject) => {
				transaction.oncomplete = () => resolve();
				transaction.onerror = () => reject(transaction.error);
			});
		} catch (error) {
			console.error('Erro ao limpar progressos sincronizados:', error);
		}
	}

	private resolvePendingReadMarksTarget(
		userId?: string,
	): { userId: string; dbPromise: Promise<IDBDatabase> } | null {
		if (!this.isBrowser || !this.dbPromise) return null;

		const targetUserId = userId || this.currentUserId;
		if (!targetUserId || targetUserId === GUEST_USER_ID) return null;

		return { userId: targetUserId, dbPromise: this.dbPromise };
	}

	private awaitWriteTransaction(tx: IDBTransaction): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
			tx.onabort = () => reject(tx.error);
		});
	}

	private async runPendingReadMarksTransaction<T>(
		mode: IDBTransactionMode,
		userId: string | undefined,
		fallback: T,
		errorContext: string,
		operation: (store: IDBObjectStore, targetUserId: string) => Promise<T>,
	): Promise<T> {
		const target = this.resolvePendingReadMarksTarget(userId);
		if (!target) return fallback;

		try {
			const db = await target.dbPromise;
			const transaction = db.transaction(
				[this.pendingReadMarksStoreName],
				mode,
			);
			const store = transaction.objectStore(
				this.pendingReadMarksStoreName,
			);
			return await operation(store, target.userId);
		} catch (error) {
			console.error(`${errorContext}:`, error);
			return fallback;
		}
	}

	/**
	 * Enfileira uma marcação de capítulo lido pendente para o usuário autenticado.
	 * Usuários guest nunca enfileiram marcações.
	 */
	async enqueuePendingReadMark(
		chapterId: string,
		userId?: string,
	): Promise<void> {
		await this.runPendingReadMarksTransaction<void>(
			'readwrite',
			userId,
			undefined,
			'Erro ao enfileirar marcação de leitura',
			(store, targetUserId) => {
				store.put({
					id: this.generateKey(chapterId, targetUserId),
					userId: targetUserId,
					chapterId,
					createdAt: Date.now(),
				} satisfies PendingReadMark);

				return this.awaitWriteTransaction(store.transaction);
			},
		);
	}

	/**
	 * Retorna todas as marcações de capítulo lido pendentes do usuário autenticado.
	 */
	async getPendingReadMarks(userId?: string): Promise<PendingReadMark[]> {
		return this.runPendingReadMarksTransaction<PendingReadMark[]>(
			'readonly',
			userId,
			[],
			'Erro ao obter marcações de leitura pendentes',
			(store, targetUserId) => {
				const request = store
					.index('userId')
					.getAll(IDBKeyRange.only(targetUserId));

				return new Promise<PendingReadMark[]>((resolve, reject) => {
					request.onsuccess = () =>
						resolve((request.result as PendingReadMark[]) || []);
					request.onerror = () => reject(request.error);
				});
			},
		);
	}

	/**
	 * Remove marcações de capítulo lido pendentes já sincronizadas.
	 */
	async removePendingReadMarks(
		chapterIds: string[],
		userId?: string,
	): Promise<void> {
		if (chapterIds.length === 0) return;

		await this.runPendingReadMarksTransaction<void>(
			'readwrite',
			userId,
			undefined,
			'Erro ao remover marcações de leitura pendentes',
			(store, targetUserId) => {
				for (const chapterId of chapterIds) {
					store.delete(this.generateKey(chapterId, targetUserId));
				}

				return this.awaitWriteTransaction(store.transaction);
			},
		);
	}
}
