import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import {
	RemoteReadingProgress,
	SaveProgressDto,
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
	/** Data do servidor para a versão que esta leitura ainda não aceita segue. */
	basedOn?: Date;
	totalPages?: number;
	completed?: boolean;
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

/** Um progresso exato. A hora sozinha não serve: o relógio pode voltar. */
export type SavedVersion = Pick<
	SaveProgressDto,
	'pageIndex' | 'timestamp' | 'completed'
>;

type ProgressDetails = Pick<ReadingProgress, 'totalPages' | 'completed'>;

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
	private currentUserId: string = GUEST_USER_ID;
	private refusedInThisSession = new Set<string>();

	constructor(@Inject(PLATFORM_ID) platformId: object) {
		this.isBrowser = isPlatformBrowser(platformId);
		if (this.isBrowser) {
			this.dbPromise = this.initDB();
		}
	}

	/**
	 * Define o usuário atual para o serviço
	 * Usado quando o usuário faz login/logout
	 */
	setCurrentUser(userId: string | null): void {
		this.currentUserId = userId || GUEST_USER_ID;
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
			// Incrementar a versão para forçar o upgrade (v4 para pending_read_marks)
			const request = indexedDB.open(this.dbName, 4);

			request.onerror = (event) => {
				console.error('Erro ao abrir IndexedDB:', event);
				reject(event);
			};

			request.onsuccess = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;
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
		try {
			const saved = await this.updateProgress(
				chapterId,
				userId,
				(local, key) => ({
					...key,
					chapterId,
					bookId,
					pageIndex,
					updatedAt: updatedAt || new Date(),
					syncedAt: null,
					basedOn: local?.syncedAt ?? local?.basedOn,
					...this.keepUnsentDetails(local, details),
				}),
			);
			if (!saved) return;
			console.log(
				`✅ Progresso salvo para usuário ${saved.userId}, capítulo ${chapterId}, página ${pageIndex}`,
			);
		} catch (error) {
			console.error('Erro ao salvar progresso de leitura:', error);
		}
	}

	/**
	 * Única entrada das linhas do servidor. A mais nova vale, mesmo com uma
	 * página menor, exceto sobre uma leitura ainda não enviada. Devolve o que
	 * valeu.
	 * @param sent progresso que esta resposta aceitou; se outro foi gravado
	 * durante o envio, ele continua pendente.
	 */
	async storeServerProgress(
		remote: RemoteReadingProgress,
		userId?: string,
		sent?: SavedVersion,
	): Promise<ReadingProgress | undefined> {
		const serverDate = new Date(remote.updatedAt ?? remote.timestamp);

		return this.updateProgress(
			remote.chapterId,
			userId,
			(local, key) =>
				local &&
				!this.isSettledBy(local, sent) &&
				this.isAheadOfServer(local, serverDate)
					? local
					: {
							...key,
							chapterId: remote.chapterId,
							bookId: remote.bookId,
							pageIndex: remote.pageIndex,
							updatedAt: serverDate,
							syncedAt: serverDate,
						},
			sent,
		);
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
			(local) =>
				local && !local.syncedAt && this.isSameVersion(local, sent)
					? { ...local, refused: true }
					: local,
			sent,
		);
		if (progress?.refused) {
			this.refusedInThisSession.add(this.versionKey(progress));
		}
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
	): ProgressDetails {
		const unsent = local?.syncedAt ? undefined : local;
		return {
			totalPages: details?.totalPages ?? unsent?.totalPages,
			completed: details?.completed ?? unsent?.completed,
		};
	}

	private isAwaitingSend(local: ReadingProgress): boolean {
		return !local.syncedAt && !local.refused;
	}

	/** Uma resposta do servidor pode chegar depois de outra mais nova. */
	private isAheadOfServer(local: ReadingProgress, serverDate: Date): boolean {
		if (local.syncedAt === null && !local.refused) return true;
		const knownVersion = local.syncedAt ?? local.basedOn ?? local.updatedAt;
		// A página recusada foi lida sobre essa mesma versão, então vale mais.
		return local.refused
			? new Date(knownVersion) >= serverDate
			: new Date(knownVersion) > serverDate;
	}

	/**
	 * Toda gravação de um progresso passa por aqui. Lê e grava na mesma
	 * transação, para não desfazer uma página virada no meio, e só deixa na
	 * fila o que ainda espera envio.
	 */
	private async updateProgress(
		chapterId: string,
		userId: string | undefined,
		update: (
			local: ReadingProgress | undefined,
			key: { id: string; userId: string },
		) => ReadingProgress | undefined,
		sent?: SavedVersion,
	): Promise<ReadingProgress | undefined> {
		if (!this.isBrowser || !this.dbPromise) return undefined;

		const targetUserId = userId || this.currentUserId;
		const id = this.generateKey(chapterId, targetUserId);

		const db = await this.dbPromise;
		const transaction = db.transaction(
			[this.storeName, this.syncStoreName],
			'readwrite',
		);
		const rows = transaction.objectStore(this.storeName);
		const queue = transaction.objectStore(this.syncStoreName);
		const row = rows.get(id);
		const queued = queue.get(chapterId);
		let result: ReadingProgress | undefined;
		queued.onsuccess = () => {
			const local = row.result as ReadingProgress | undefined;
			result = update(local, { id, userId: targetUserId });
			if (result && result !== local) rows.put(result);

			const item = queued.result as SyncQueueItem | undefined;
			if (!item || this.ownerOf(item) !== targetUserId) return;
			const isSettled = result
				? !this.isAwaitingSend(result)
				: item.timestamp === sent?.timestamp;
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
	 * Mantém a maior página e a conclusão, de quem quer que sejam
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

			// Só migra o que o guest acrescenta: uma página maior ou a conclusão
			if (
				!userProgress ||
				progress.pageIndex > userProgress.pageIndex ||
				(progress.completed && !userProgress.completed)
			) {
				// A API adota a página que vem com a conclusão, mesmo se menor.
				const pageIndex = Math.max(
					progress.pageIndex,
					userProgress?.pageIndex ?? 0,
				);
				await this.saveProgress(
					progress.chapterId,
					progress.bookId,
					pageIndex,
					userId,
					undefined,
					progress,
				);
				console.log(
					`✅ Migrado: ${progress.chapterId} (página ${pageIndex})`,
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
