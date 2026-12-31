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
	Subject,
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

const FILE_UUID = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?=\.\w+$)/i;

/**
 * Tells whether two addresses are of the same page. Once a page is processed,
 * the API moves it and changes its extension, but a new scrape gives it another
 * UUID. Other files, from other servers, may share a name.
 */
function pageKey(path: string): string {
	return path.match(FILE_UUID)?.[0] ?? path;
}

/** The saved pages that are still the ones of the chapter, null for the others. */
function savedPagesByPosition(
	saved: OfflineChapter | undefined,
	pageKeys: string[],
): (Blob | null)[] {
	const missing = new Set(saved?.missingPages);
	const pages = saved?.pages.values();
	const savedKeys = saved?.pageKeys ?? [];
	// The API can cut a page in two and keep the address for the first part.
	const isSameLength = savedKeys.length === pageKeys.length;

	return pageKeys.map((key, position) => {
		if (missing.has(position)) return null;
		const page = pages?.next().value ?? null;
		return isSameLength && savedKeys[position] === key ? page : null;
	});
}

type PagesContent = Pick<
	OfflineChapter,
	'pages' | 'status' | 'missingPages' | 'pageKeys'
>;

function pagesContent(
	blobs: (Blob | null)[],
	pageKeys: string[],
): PagesContent {
	const pages = blobs.filter((blob) => blob !== null);
	if (pages.length === blobs.length) {
		return {
			pages,
			pageKeys,
			status: 'completed',
			missingPages: undefined,
		};
	}
	return {
		pages,
		pageKeys,
		status: 'partial',
		missingPages: blobs.flatMap((blob, position) =>
			blob ? [] : [position],
		),
	};
}

function mergeChapters(
	current: OfflineChapter,
	downloaded: OfflineChapter,
): OfflineChapter {
	if (isComplete(downloaded)) return downloaded;
	if (isComplete(current)) return current;

	const pageKeys = downloaded.pageKeys ?? [];
	const known = savedPagesByPosition(current, pageKeys);
	const blobs = savedPagesByPosition(downloaded, pageKeys).map(
		(blob, position) => blob ?? known[position],
	);
	return { ...downloaded, ...pagesContent(blobs, pageKeys) };
}

/** Downloads one chapter and tells whether it was saved whole. */
export type BookDownload = (
	book: Book | BookBasic,
	chapter: Chapter,
) => Promise<boolean>;

interface ChaptersChange {
	deletingBook?: string;
	deletedBook?: string;
}

interface DownloadRun {
	bookSaved: boolean;
	wasDeleted: () => boolean;
}

/** The reader deleted the book while its chapters were being downloaded. */
export class BookDeletedError extends Error {
	constructor() {
		super('The book was deleted during the download');
	}
}

@Injectable({
	providedIn: 'root',
})
export class DownloadService {
	private ongoingWork = inject(OngoingWorkService);
	private dbPromise?: Promise<IDBPDatabase<GatunoOfflineDB>>;
	/** Books with a saved chapter, and whether one is complete; undefined until read again. */
	private savedBooks?: Promise<Map<string, boolean>>;
	/** Tells the other tabs that the saved chapters changed. */
	private chaptersChanged?: BroadcastChannel;
	private bookDeletedSubject = new Subject<string>();
	/** Ids of the books deleted, in this tab or in another one. */
	public bookDeleted$ = this.bookDeletedSubject.asObservable();
	/** How many times each book was deleted, to tell the runs started before. */
	private deletions = new Map<string, number>();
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
				channel.onmessage = ({
					data,
				}: MessageEvent<ChaptersChange>) => {
					this.savedBooks = undefined;
					if (data.deletingBook) this.stopRuns(data.deletingBook);
					if (data.deletedBook) {
						this.bookDeletedSubject.next(data.deletedBook);
					}
				};
				this.chaptersChanged = channel;
				inject(DestroyRef).onDestroy(() => channel.close());
			}
		}
	}

	private forgetSavedBooks(change: ChaptersChange = {}) {
		this.savedBooks = undefined;
		this.chaptersChanged?.postMessage(change);
	}

	private stopRuns(bookId: string) {
		this.deletions.set(bookId, (this.deletions.get(bookId) ?? 0) + 1);
		this.clearProgress((progress) => progress.bookId === bookId);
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

	private async saveBook(
		book: Book | BookBasic,
		coverBlob: Blob,
		run: DownloadRun,
	): Promise<void> {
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
		const tx = db.transaction('books', 'readwrite');
		const saved = await tx.store.get(book.id);
		if (run.wasDeleted()) throw new BookDeletedError();
		await tx.store.put({
			...offlineBook,
			partialChapterIds: saved?.partialChapterIds,
		});
		await tx.done;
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
		this.forgetSavedBooks();
		this.clearProgress((progress) => progress.chapterId === chapterId);
	}

	async deleteBook(bookId: string): Promise<void> {
		if (!this.dbPromise) return;
		// Before the transaction, so that no run can write after it unnoticed.
		this.stopRuns(bookId);
		this.forgetSavedBooks({ deletingBook: bookId });
		const db = await this.dbPromise;

		await this.ongoingWork.track(async () => {
			// Numa só transação, para que nenhum capítulo entre no meio
			const tx = db.transaction(['books', 'chapters'], 'readwrite');
			const chapters = tx.objectStore('chapters');
			const ids = await chapters.index('by-book').getAllKeys(bookId);
			await Promise.all([
				...ids.map((id) => chapters.delete(id)),
				tx.objectStore('books').delete(bookId),
				tx.done,
			]);
			this.forgetSavedBooks({ deletedBook: bookId });
			this.bookDeletedSubject.next(bookId);
		});
	}

	private clearProgress(isGone: (progress: DownloadProgress) => boolean) {
		const currentMap = this.progressSubject.value;
		let changed = false;
		for (const [key, value] of currentMap.entries()) {
			if (isGone(value)) {
				currentMap.delete(key);
				changed = true;
			}
		}
		if (changed) {
			this.progressSubject.next(new Map(currentMap));
		}
	}

	/** Whether some chapter can be read offline from start to end. */
	async isBookDownloaded(bookId: string): Promise<boolean> {
		return (await this.getSavedBooks()).get(bookId) === true;
	}

	/** Whether the book takes up space here, even with only partial chapters. */
	async hasSavedChapters(bookId: string): Promise<boolean> {
		return (await this.getSavedBooks()).has(bookId);
	}

	private async getSavedBooks(): Promise<Map<string, boolean>> {
		if (!this.dbPromise) return new Map();
		// Without the channel, the changes of other tabs would go unnoticed.
		if (!this.chaptersChanged) this.savedBooks = undefined;

		this.savedBooks ??= this.readSavedBooks(this.dbPromise);
		const reading = this.savedBooks;
		try {
			return await reading;
		} catch (error) {
			if (this.savedBooks === reading) this.savedBooks = undefined;
			throw error;
		}
	}

	private async readSavedBooks(
		dbPromise: Promise<IDBPDatabase<GatunoOfflineDB>>,
	): Promise<Map<string, boolean>> {
		const tx = (await dbPromise).transaction(['books', 'chapters']);
		// Only the keys: the chapters carry blobs that can weigh hundreds of MB.
		const byBook = tx.objectStore('chapters').index('by-book');
		const savedBooks = new Map<string, boolean>();
		let cursor = await byBook.openKeyCursor(null, 'nextunique');
		while (cursor) {
			savedBooks.set(cursor.key, true);
			cursor = await cursor.continue();
		}

		await Promise.all(
			[...savedBooks.keys()].map(async (bookId) => {
				const book = await tx.objectStore('books').get(bookId);
				const partial = new Set(book?.partialChapterIds);
				if (partial.size === 0) return;
				const chapterIds = await byBook.getAllKeys(bookId);
				savedBooks.set(
					bookId,
					chapterIds.some((id) => !partial.has(id)),
				);
			}),
		);
		return savedBooks;
	}

	/**
	 * Ponto de entrada de todo download. Chame assim que o leitor pedir, antes
	 * de buscar os capítulos, e use a função devolvida para cada um deles: se o
	 * livro for excluído no caminho, ela falha com `BookDeletedError` em vez de
	 * trazê-lo de volta.
	 */
	async startBookDownload(bookId: string): Promise<BookDownload> {
		const startedAfter = this.deletions.get(bookId);
		const run: DownloadRun = {
			bookSaved: false,
			wasDeleted: () => this.deletions.get(bookId) !== startedAfter,
		};
		run.bookSaved = !!(await this.getBook(bookId));
		return (book, chapter) => this.downloadChapter(book, chapter, run);
	}

	/** Only once per run: after that, a missing book is a deleted one. */
	private async ensureBook(
		book: Book | BookBasic,
		run: DownloadRun,
	): Promise<void> {
		if (!(await this.getBook(book.id))) {
			if (run.bookSaved) throw new BookDeletedError();
			const coverBlob = await this.fetchImageBlob(book.cover);
			await this.saveBook(book, coverBlob, run);
		}
		run.bookSaved = true;
	}

	/**
	 * Baixa o capítulo, ou só as páginas que faltam quando ele está parcial.
	 * Devolve se o capítulo ficou salvo por inteiro.
	 */
	private async downloadChapter(
		book: Book | BookBasic,
		chapter: Chapter,
		run: DownloadRun,
	): Promise<boolean> {
		if (!this.dbPromise) return false;
		const db = await this.dbPromise;
		const saved = await db.get('chapters', chapter.id);
		if (run.wasDeleted()) throw new BookDeletedError();

		const contentType: ContentType = chapter.contentType || 'image';
		const total = contentType === 'image' ? chapter.pages.length : 1;
		const publishCompleted = () =>
			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total,
				current: total,
				status: 'completed',
			});
		if (saved && isComplete(saved)) {
			publishCompleted();
			return true;
		}

		try {
			await this.ensureBook(book, run);
			if (run.wasDeleted()) throw new BookDeletedError();

			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total,
				current: 0,
				status: 'downloading',
			});

			const content = await this.fetchContent(
				book.id,
				chapter,
				contentType,
				run,
				saved,
			);
			const offlineChapter = await this.storeChapter(
				{
					id: chapter.id,
					bookId: book.id,
					title: chapter.title,
					index: chapter.index,
					contentType,
					status: 'completed',
					downloadedAt: new Date(),
					next: chapter.next,
					previous: chapter.previous,
					...content,
				},
				run,
			);
			this.forgetSavedBooks();
			if (run.wasDeleted()) throw new BookDeletedError();

			if (isComplete(offlineChapter)) {
				publishCompleted();
				return true;
			}
			this.updateProgress(chapter.id, {
				chapterId: chapter.id,
				bookId: book.id,
				total,
				current: offlineChapter.pages.length,
				status: 'error',
			});
			return false;
		} catch (error) {
			console.error('Download failed', error);
			// Another download may have stored the whole chapter meanwhile.
			const stored = await this.getChapter(chapter.id).catch(
				() => undefined,
			);
			const deleted = run.wasDeleted();
			if (!deleted && stored && isComplete(stored)) {
				publishCompleted();
				return true;
			}
			// The deletion cleared the progress: what is there is from a newer run.
			if (!deleted || !this.progressSubject.value.has(chapter.id)) {
				this.updateProgress(chapter.id, {
					chapterId: chapter.id,
					bookId: book.id,
					total: 0,
					current: 0,
					status: 'error',
				});
			}
			throw deleted ? new BookDeletedError() : error;
		}
	}

	/** Another download, maybe in another tab, may have stored more pages meanwhile. */
	private async storeChapter(
		downloaded: OfflineChapter,
		run: DownloadRun,
	): Promise<OfflineChapter> {
		if (!this.dbPromise) return downloaded;
		const db = await this.dbPromise;
		const tx = db.transaction(['books', 'chapters'], 'readwrite');
		const books = tx.objectStore('books');
		const book = await books.get(downloaded.bookId);
		if (!book || run.wasDeleted()) throw new BookDeletedError();

		const chapters = tx.objectStore('chapters');
		const current = await chapters.get(downloaded.id);
		const chapter = current
			? mergeChapters(current, downloaded)
			: downloaded;
		await chapters.put(chapter);

		const partial = new Set(book.partialChapterIds);
		if (partial.has(chapter.id) === isComplete(chapter)) {
			if (isComplete(chapter)) partial.delete(chapter.id);
			else partial.add(chapter.id);
			await books.put({ ...book, partialChapterIds: [...partial] });
		}
		await tx.done;
		return chapter;
	}

	private async fetchContent(
		bookId: string,
		chapter: Chapter,
		contentType: ContentType,
		run: DownloadRun,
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

		return this.fetchPages(bookId, chapter, run, saved);
	}

	private async fetchPages(
		bookId: string,
		chapter: Chapter,
		run: DownloadRun,
		saved?: OfflineChapter,
	): Promise<PagesContent> {
		// The API does not order the pages, and missingPages holds positions.
		const pages = [...chapter.pages].sort(
			(a, b) => Number(a.index) - Number(b.index),
		);
		const pageKeys = pages.map(({ path }) => pageKey(path));
		const blobs = savedPagesByPosition(saved, pageKeys);

		await Promise.all(
			pages.map(async (page, position) => {
				if (blobs[position]) return;
				try {
					blobs[position] = await this.fetchImageBlob(page.path);
					if (run.wasDeleted()) return;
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

		if (!blobs.some(Boolean)) {
			throw new Error('No page of the chapter was downloaded');
		}
		return pagesContent(blobs, pageKeys);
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
