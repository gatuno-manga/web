/**
 * Modelo de dados para progresso de leitura remoto (servidor).
 */
export interface RemoteReadingProgress {
	id: string;
	userId: string;
	chapterId: string;
	bookId: string;
	pageIndex: number;
	timestamp: Date;
	version: number;
	totalPages?: number;
	completed?: boolean;
	updatedAt?: Date;
	deleted?: boolean;
}

/**
 * Progresso de um capítulo como o servidor o tem, vivo ou apagado.
 */
export type ServerProgress = Pick<
	RemoteReadingProgress,
	'chapterId' | 'bookId' | 'pageIndex' | 'deleted'
> & { updatedAt: Date };

/**
 * Aviso de que o progresso de um capítulo foi apagado.
 */
export interface ProgressDeletedEvent {
	chapterId: string;
	updatedAt: Date;
}

/**
 * Aviso de que todo o progresso de um livro foi apagado.
 */
export interface BookProgressDeletedEvent {
	bookId: string;
	updatedAt: Date;
}

/**
 * DTO para salvar progresso de leitura no servidor.
 */
export interface SaveProgressDto {
	chapterId: string;
	bookId: string;
	pageIndex: number;
	timestamp?: number;
	totalPages?: number;
	completed?: boolean;
	/** O `updatedAt` do servidor em que este progresso se baseia. */
	baseUpdatedAt?: Date;
}

/**
 * DTO para sincronizar progresso de leitura.
 */
export interface SyncReadingProgressDto {
	progress: SaveProgressDto[];
	lastSyncAt?: Date;
}

/**
 * Resposta da sincronização em lote.
 */
export interface SyncReadingProgressResult {
	/** O que mudou na conta desde o cursor enviado. */
	synced: ServerProgress[];
	/** Uma resposta por linha enviada; sem `progress`, a linha foi recusada. */
	results: {
		index: number;
		status: 'accepted' | 'conflict' | 'rejected';
		reason?: 'chapter_not_found' | 'invalid';
		progress?: ServerProgress;
	}[];
	cursor: Date | null;
}
