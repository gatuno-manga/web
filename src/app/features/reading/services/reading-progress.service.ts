import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { RemoteReadingProgress } from '@models/reading-progress-events.model';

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
}

export interface SyncQueueItem {
	chapterId: string;
	bookId: string;
	pageIndex: number;
	timestamp: number;
	totalPages?: number;
	completed?: boolean;
	accessToken: string;
}

export interface PendingReadMark {
	id: string; // Chave composta: `${userId}_${chapterId}`
	userId: string;
	chapterId: string;
	createdAt: number;
}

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
	): Promise<void> {
		if (!this.isBrowser || !this.dbPromise) return;

		const targetUserId = userId || this.currentUserId;

		try {
			const db = await this.dbPromise;
			if (!db) return;
			return new Promise((resolve, reject) => {
				const transaction = db.transaction(
					[this.storeName],
					'readwrite',
				);
				const store = transaction.objectStore(this.storeName);

				const progress: ReadingProgress = {
					id: this.generateKey(chapterId, targetUserId),
					chapterId,
					bookId,
					userId: targetUserId,
					pageIndex,
					updatedAt: updatedAt || new Date(),
					syncedAt: null,
				};

				const request = store.put(progress);

				request.onsuccess = () => {
					console.log(
						`✅ Progresso salvo para usuário ${targetUserId}, capítulo ${chapterId}, página ${pageIndex}`,
					);
					resolve();
				};
				request.onerror = () => reject(request.error);
			});
		} catch (error) {
			console.error('Erro ao salvar progresso de leitura:', error);
		}
	}

	/**
	 * Segue o progresso do servidor, mesmo para uma página menor, exceto se
	 * este navegador tem um progresso ainda não enviado. Devolve o que valeu.
	 */
	async storeServerProgress(
		remote: RemoteReadingProgress,
		userId?: string,
	): Promise<ReadingProgress | undefined> {
		const serverDate = new Date(remote.updatedAt ?? remote.timestamp);

		return this.updateProgress(remote.chapterId, userId, (local, key) =>
			local && this.isAheadOfServer(local, serverDate)
				? local
				: {
						...key,
						chapterId: remote.chapterId,
						bookId: remote.bookId,
						pageIndex: remote.pageIndex,
						updatedAt: serverDate,
						syncedAt: serverDate,
					},
		);
	}

	/**
	 * Registra que o servidor aceitou o progresso gravado em `savedAt`. Uma
	 * página virada durante o envio continua pendente.
	 */
	async markSynced(
		chapterId: string,
		savedAt: Date,
		syncedAt: Date,
		userId?: string,
	): Promise<void> {
		await this.updateProgress(chapterId, userId, (local) =>
			local && new Date(local.updatedAt) <= savedAt
				? { ...local, syncedAt }
				: local,
		);
	}

	/** Uma resposta do servidor pode chegar depois de outra mais nova. */
	private isAheadOfServer(local: ReadingProgress, serverDate: Date): boolean {
		return (
			local.syncedAt === null ||
			new Date(local.syncedAt ?? local.updatedAt) > serverDate
		);
	}

	/** Lê e grava na mesma transação, para não desfazer uma página virada no meio. */
	private async updateProgress(
		chapterId: string,
		userId: string | undefined,
		update: (
			local: ReadingProgress | undefined,
			key: { id: string; userId: string },
		) => ReadingProgress | undefined,
	): Promise<ReadingProgress | undefined> {
		if (!this.isBrowser || !this.dbPromise) return undefined;

		const targetUserId = userId || this.currentUserId;
		const id = this.generateKey(chapterId, targetUserId);

		const db = await this.dbPromise;
		const transaction = db.transaction([this.storeName], 'readwrite');
		const store = transaction.objectStore(this.storeName);
		const request = store.get(id);
		let result: ReadingProgress | undefined;
		request.onsuccess = () => {
			const local = request.result as ReadingProgress | undefined;
			result = update(local, { id, userId: targetUserId });
			if (result && result !== local) store.put(result);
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
	 * Mantém o maior progresso entre guest e usuário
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

			// Só migra se o progresso guest for maior
			if (!userProgress || progress.pageIndex > userProgress.pageIndex) {
				await this.saveProgress(
					progress.chapterId,
					progress.bookId,
					progress.pageIndex,
					userId,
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
