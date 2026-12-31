import {
	Author,
	ContentFormat,
	ContentType,
	DocumentFormat,
	SensitiveContentResponse,
	tag,
} from './book.models';

export interface OfflineBook {
	id: string;
	title: string;
	cover: Blob;
	description: string;
	publication: number;
	authors: Author[];
	tags: tag[];
	sensitiveContent: SensitiveContentResponse[];
	totalChapters: number;
	/** Tells partial chapters without reading them; may hold deleted ones. */
	partialChapterIds?: string[];
	updatedAt: Date;
	blurHash?: string;
	dominantColor?: string;
}

export interface OfflineChapter {
	id: string;
	bookId: string;
	title: string;
	index: number;
	downloadedAt: Date;
	next?: string;
	previous?: string;
	// Multi-format support
	contentType: ContentType;
	pages: Blob[]; // IMAGE: array of image blobs, without the missing ones
	status?: 'completed' | 'partial'; // absent in chapters saved by older versions
	missingPages?: number[]; // PARTIAL: zero-based positions in the whole chapter
	pageKeys?: string[]; // IMAGE: which page each position holds, missing ones too
	content?: string; // TEXT: markdown/html content
	contentFormat?: ContentFormat; // TEXT: format type
	document?: Blob; // DOCUMENT: single PDF/EPUB blob
	documentFormat?: DocumentFormat; // DOCUMENT: format type
}

export type DownloadStatus = 'pending' | 'downloading' | 'completed' | 'error';

export interface DownloadProgress {
	chapterId: string;
	bookId: string;
	total: number;
	current: number;
	status: DownloadStatus;
}
