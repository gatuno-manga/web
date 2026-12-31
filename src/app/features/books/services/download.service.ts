import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
	DestroyRef,
	Inject,
	Injectable,
	inject,
	PLATFORM_ID,
} from '@angular/core';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { environment } from '@environments/environment';
import { Book, BookBasic, Chapter, ContentType } from '@models/book.models';
import {
	DownloadProgress,
	OfflineBook,
	OfflineChapter,
} from '@models/offline.models';
import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
	BehaviorSubject,
	distinctUntilChanged,
	finalize,
	firstValueFrom,
	map,
	Observable,
} from 'rxjs';

interface GatunoOfflineDB extends DBSchema {
	books: {
		key: string;
		value: OfflineBook;
	};
	chapters: {
		key: string;
		value: OfflineChapter;
		indexes: { 'by-book': string };
	};
}

/** Chapters saved before the status existed count as complete. */
function isComplete(chapter: OfflineChapter): boolean {
	return chapter.status !== 'partial';
}

function savedPagesByPosition(
	saved: OfflineChapter | undefined,
	total: number,
): (Blob | null)[] {
	const missing = new Set(saved?.missingPages);
	const pages = saved?.pages ?? [];
	// Another page count means that the chapter changed since it was saved.
	if (pages.length + missing.size !== total) return Array(total).fill(null);

	let next = 0;
	return Array.from({ length: total }, (_, position) =>
		missing.has(position) ? null : pages[next++],
	);
}

@Injectable({
	providedIn: 'root',
})
export class DownloadService {
	private ongoingWork = inject(OngoingWorkService);
	private dbPromise?: Promise<IDBPDatabase<GatunoOfflineDB>>;
	/** Ids of the books with a saved chapter; undefined until read again. */
	private downloadedBooks?: Promise<Set<string>>;
	/** Tells the other tabs that the saved chapters changed. */
	private chaptersChanged?: BroadcastChannel;
	private progressSubject = new BehaviorSubject<
		Map<string, DownloadProgress>
	>(new Map());
	public downloadProgress$ = this.progressSubject.asObservable();

	constructor(
		private http: HttpClient,
		@Inject(PLATFORM_ID) private platformId: object,
	) {
		if (isPlatformBrowser(this.platformId)) {
			this.dbPromise = openDB<GatunoOfflineDB>('GatunoOfflineDB', 1, {
				upgrade(db) {
					db.createObjectStore('books', { keyPath: 'id' });
					const chapterStore = db.createObjectStore('chapters', {
						keyPath: 'id',
					});
					chapterStore.createIndex('by-book', 'bookId');
				},
			});
			if (typeof BroadcastChannel !== 'undefined') {
				const channel = new BroadcastChannel('gatuno-offline-chapters');
				channel.onmessage = () => {
					this.downloadedBooks = undefined;
				};
				this.chaptersChanged = channel;
				inject(DestroyRef).onDestroy(() => channel.close());
			}
		}
	}

	private forgetDownloadedBooks() {
		this.downloadedBooks = undefined;
		this.chaptersChanged?.postMessage(null);
	}

	private updateProgress(chapterId: string, progress: DownloadProgress) {
		const currentMap = this.progressSubject.value;
		currentMap.set(chapterId, progress);
		this.progressSubject.next(new Map(currentMap));
	}

	/**
	 * Retorna o progresso agregado de um livro
	 */
	getBookDownloadProgress(bookId: string): Observable<DownloadProgress[]> {
		return this.downloadProgress$.pipe(
			map((progressMap) => {
				return Array.from(progressMap.values()).filter(
					(p) => p.bookId === bookId,
				);
			}),
			distinctUntilChanged(
				(previous, current) =>
					previous.length === current.length &&
					previous.every((p, i) => p === current[i]),
			),
		);
	}

	async saveBook(book: Book | BookBasic, coverBlob: Blob): Promise<void> {
		if (!this.dbPromise) return;
		const db = await this.dbPromise;

		let totalChapters = 0;
		if ('totalChapters' in book) {
			totalChapters = book.totalChapters;
		} else if ('chapters' in book && Array.isArray(book.chapters)) {
			totalChapters = book.chapters.length;
		}

		const offlineBook: OfflineBook = {
			id: book.id,
			title: book.title,
			cover: coverBlob,
			description: book.description,
			publication: book.publication,
			authors: book.authors,
			tags: book.tags,
			sensitiveContent: book.sensitiveContent,
			totalChapters: totalChapters,
			updatedAt: new Date(),
			blurHash: book.blurHash,
			dominantColor: book.dominantColor,
		};
		await db.put('books', offlineBook);
	}

	async getBook(bookId: string): Promise<OfflineBook | undefined> {
		if (!this.dbPromise) return undefined;
		const db = await this.dbPromise;
		return db.get('books', bookId);
	}

	async getAllBooks(): Promise<OfflineBook[]> {
		if (!this.dbPromise) return [];
		const db = await this.dbPromise;
		return db.getAll('books');
	}

	async getChapter(chapterId: string): Promise<OfflineChapter | undefined> {
		if (!this.dbPromise) return undefined;
		const db = await this.dbPromise;
		return db.get('chapters', chapterId);
	}

	async getChaptersByBook(bookId: string): Promise<OfflineChapter[]> {
		if (!this.dbPromise) return [];
		const db = await this.dbPromise;
		return db.getAllFromIndex('chapters', 'by-book', bookId);
	}

	/** False for a partial chapter: getChapter tells what it lacks. */
	async isChapterDownloaded(chapterId: string): Promise<boolean> {
		if (!this.dbPromise) return false;
		const chapter = await this.getChapter(chapterId);
		return !!chapter && isComplete(chapter);
	}

	async deleteChapter(chapterId: string): Promise<void> {
		if (!this.dbPromise) return;
		const db = await this.dbPromise;
		await db.delete('chapters', chapterId);
		this.forgetDownloadedBooks();
	}

	async deleteBook(bookId: string): Promise<void> {
		if (!this.dbPromise) return;
		const db = await this.dbPromise;

		await this.ongoingWork.track(async () => {
			// Deletar todos os capítulos do livro
			const chapters = await this.getChaptersByBook(bookId);
			for (const chapter of chapters) {
				await db.delete('chapters', chapter.id);
			}

			this.forgetDownloadedBooks();

			// Deletar o livro
			await db.delete('books', bookId);
		});

		// Limpar progresso se existir
		const currentMap = this.progressSubject.value;
		let changed = false;
		for (const [key, value] of currentMap.entries()) {
			if (value.bookId === bookId) {
				currentMap.delete(key);
				changed = true;
			}
		}
		if (changed) {
			this.progressSubject.next(new Map(currentMap));
		}
	}

	async isBookDownloaded(bookId: string): Promise<boolean> {
		if (!this.dbPromise) return false;
		// Without the channel, the changes of other tabs would go unnoticed.
		if (!this.chaptersChanged) this.downloadedBooks = undefined;

		this.downloadedBooks ??= this.readDownloadedBooks(this.dbPromise);
		const reading = this.downloadedBooks;
		try {
			return (await reading).has(bookId);
		} catch (error) {
			if (this.downloadedBooks === reading) {
				this.downloadedBooks = undefined;
			}
			throw error;
		}
	}

	private async readDownloadedBooks(
		dbPromise: Promise<IDBPDatabase<GatunoOfflineDB>>,
	): Promise<Set<string>> {
		const db = await dbPromise;
		const bookIds = new Set<string>();
		// Only the keys: the chapters carry blobs that can weigh hundreds of MB.
		let cursor = await db
			.transaction('chapters')
			.store.index('by-book')
			.openKeyCursor(null, 'nextunique');
		while (cursor) {
			bookIds.add(cursor.key);
			cursor = await cursor.continue();
		}
		return bookIds;
	}

	/**
	 * Baixa o capítulo, ou só as páginas que faltam quando ele está parcial.
	 * Devolve se o capítulo ficou salvo por inteiro.
	 */
	async downloadChapter(
		book: Book | BookBasic,
		chapter: Chapter,
	): Promise<boolean> {
		if (!this.dbPromise) return false;
		const db = await this.dbPromise;
		const saved = await db.get('chapters', chapter.id);
		if (saved && isComplete(saved)) return true;

		const contentType: ContentType = chapter.contentType || 'image';
		const total = contentType === 'image' ? chapter.pages.length : 1;

		try {
			const savedBook = await this.getBook(book.id);
			if (!savedBook) {
				const coverBlob = await this.fetchImageBlob(book.cover);
				await this.saveBook(book, coverBlob);
			}

			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total,
				current: 0,
				status: 'downloading',
			});

			const offlineChapter: OfflineChapter = {
				id: chapter.id,
				bookId: book.id,
				title: chapter.title,
				index: chapter.index,
				contentType,
				status: 'completed',
				downloadedAt: new Date(),
				next: chapter.next,
				previous: chapter.previous,
				...(await this.fetchContent(
					book.id,
					chapter,
					contentType,
					saved,
				)),
			};
			await db.put('chapters', offlineChapter);
			this.forgetDownloadedBooks();

			const complete = isComplete(offlineChapter);
			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total,
				current: complete ? total : offlineChapter.pages.length,
				status: complete ? 'completed' : 'error',
			});
			return complete;
		} catch (error) {
			console.error('Download failed', error);
			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total: 0,
				current: 0,
				status: 'error',
			});
			throw error;
		}
	}

	private async fetchContent(
		bookId: string,
		chapter: Chapter,
		contentType: ContentType,
		saved?: OfflineChapter,
	): Promise<Pick<OfflineChapter, 'pages'> & Partial<OfflineChapter>> {
		if (contentType === 'text') {
			if (!chapter.content) throw new Error('Chapter has no text');
			return {
				pages: [],
				content: chapter.content,
				contentFormat: chapter.contentFormat,
			};
		}

		if (contentType === 'document') {
			if (!chapter.documentPath) {
				throw new Error('Chapter has no document');
			}
			const document = await firstValueFrom(
				this.http.get(this.resolveAssetUrl(chapter.documentPath), {
					responseType: 'blob',
				}),
			);
			if (!document) throw new Error('Failed to download document');
			return {
				pages: [],
				document,
				documentFormat: chapter.documentFormat,
			};
		}

		return this.fetchPages(bookId, chapter, saved);
	}

	private async fetchPages(
		bookId: string,
		chapter: Chapter,
		saved?: OfflineChapter,
	): Promise<Pick<OfflineChapter, 'pages' | 'status' | 'missingPages'>> {
		// The API does not order the pages, and missingPages holds positions.
		const pages = [...chapter.pages].sort(
			(a, b) => Number(a.index) - Number(b.index),
		);
		const blobs = savedPagesByPosition(saved, pages.length);

		await Promise.all(
			pages.map(async (page, position) => {
				if (blobs[position]) return;
				try {
					blobs[position] = await this.fetchImageBlob(page.path);
					this.updateProgress(chapter.id, {
						chapterId: chapter.id,
						bookId,
						total: pages.length,
						current: blobs.filter(Boolean).length,
						status: 'downloading',
					});
				} catch (e) {
					console.warn(`Failed to download page ${page.path}`, e);
				}
			}),
		);

		const downloaded = blobs.filter((blob) => blob !== null);
		if (downloaded.length === 0) {
			throw new Error('No page of the chapter was downloaded');
		}
		if (downloaded.length === pages.length) return { pages: downloaded };

		return {
			pages: downloaded,
			status: 'partial',
			missingPages: blobs.flatMap((blob, position) =>
				blob ? [] : [position],
			),
		};
	}

	private resolveAssetUrl(path: string): string {
		if (!path) return '';
		// Already absolute URL - return as-is
		if (path.startsWith('http://') || path.startsWith('https://'))
			return path;
		// Relative URL: resolve against API base URL
		const base = (environment.apiURL || '')
			.replace(/\/api\/?$/, '')
			.replace(/\/+$/, '');
		const cleanPath = path.replace(/^\/+/, '');
		return `${base}/${cleanPath}`;
	}

	/**
	 * Converts an absolute API URL to a relative path so the Angular dev server
	 * proxy can follow any cross-origin redirects (e.g. to MinIO) server-side,
	 * preventing CORS errors in the browser.
	 */
	private toProxyRelativeUrl(url: string): string {
		if (!isPlatformBrowser(this.platformId)) return url;
		try {
			const apiOrigin = new URL(
				environment.apiURL || window.location.origin,
			).origin;
			const parsed = new URL(url);
			if (parsed.origin === apiOrigin) {
				// Return just the path+query so the request goes through the
				// Angular dev-server proxy (e.g. /api/data/books/...)
				return parsed.pathname + parsed.search;
			}
		} catch {
			// fall through
		}
		return url;
	}

	private isExternalUrl(url: string): boolean {
		if (!url.startsWith('http://') && !url.startsWith('https://'))
			return false;
		try {
			const apiOrigin = new URL(
				environment.apiURL || window.location.origin,
			).origin;
			const urlOrigin = new URL(url).origin;
			return urlOrigin !== apiOrigin;
		} catch {
			return false;
		}
	}

	private async fetchImageBlob(url: string): Promise<Blob> {
		const resolvedUrl = this.resolveAssetUrl(url);

		// For genuinely external URLs (e.g. a public CDN on a different domain)
		// use native fetch without any custom headers that could trigger CORS preflight.
		if (this.isExternalUrl(resolvedUrl)) {
			const response = await fetch(resolvedUrl);
			if (!response.ok) {
				throw new Error(
					`Failed to fetch image: ${response.status} ${response.statusText}`,
				);
			}
			return response.blob();
		}

		// For internal API URLs that may redirect to MinIO/S3, use a relative URL
		// so the Angular dev-server proxy follows the redirect server-side.
		// This avoids the browser making a cross-origin request to the storage server.
		const proxyUrl = this.toProxyRelativeUrl(resolvedUrl);
		return firstValueFrom(
			this.http.get(proxyUrl, { responseType: 'blob' }),
		);
	}

	saveToDevice(url: string, filename: string) {
		const resolvedUrl = this.resolveAssetUrl(url);
		const triggerDownload = (blob: Blob) => {
			const a = document.createElement('a');
			const objectUrl = URL.createObjectURL(blob);
			a.href = objectUrl;
			a.download = filename;
			a.click();
			URL.revokeObjectURL(objectUrl);
		};
		const finish = this.ongoingWork.start();

		if (this.isExternalUrl(resolvedUrl)) {
			// Use native fetch for external URLs to avoid CORS from Angular interceptor headers
			fetch(resolvedUrl)
				.then((response) => {
					if (!response.ok)
						throw new Error(`HTTP ${response.status}`);
					return response.blob();
				})
				.then(triggerDownload)
				.catch((err) =>
					console.error('Failed to save image to device', err),
				)
				.finally(finish);
			return;
		}

		// Use a proxy-relative URL so the dev server follows any storage redirects server-side
		const proxyUrl = this.toProxyRelativeUrl(resolvedUrl);
		this.http
			.get(proxyUrl, { responseType: 'blob' })
			.pipe(finalize(finish))
			.subscribe((blob) => {
				triggerDownload(blob);
			});
	}
}
