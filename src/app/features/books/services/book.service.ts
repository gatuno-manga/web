import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, NgZone, PLATFORM_ID } from '@angular/core';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { environment } from '@environments/environment';
import {
	Book,
	BookBasic,
	BookDetail,
	BookFilterInput,
	BookList,
	BookPageOptions,
	BookSummary,
	ChapterCursorOptions,
	ChapterCursorPage,
	Chapterlist,
	ChapterReadState,
	Cover,
	HomeBooksData,
	HomeBooksRequest,
	ImageMetadata,
	PaginatedBookResponse,
	ScrapingStatus,
	UpdateBookDto,
} from '@models/book.models';
import { BookTitleCheckResult } from '@models/book-admin.models';
import { Paginated } from '@models/miscellaneous.models';
import { firstValueFrom, from, Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { DownloadService } from './download.service';
import { SensitiveContentService } from './sensitive-content.service';
import { TagsService } from './tags.service';

/** Smallest `limit` the REST lists accept. */
const MIN_PAGE_SIZE = 5;
const HOME_SHELF_SIZE = 7;
const READ_STATES_LIMIT = 2000;
const SYNOPSIS_MAX_LENGTH = 320;

type HomeBookNode = Omit<
	BookSummary,
	'cover' | 'blurHash' | 'dominantColor' | 'description'
> & {
	description: string | null;
	covers: {
		url: string;
		isMain: boolean;
		metadata?: Pick<ImageMetadata, 'blurHash' | 'dominantColor'> | null;
	}[];
};

interface HomeBooksResponse {
	data: {
		latestUpdated?: { data: HomeBookNode[] };
		recentlyAdded?: { data: HomeBookNode[] };
		continueReading?: { data: HomeBookNode[] };
		readStates?: { chapters: { data: ChapterReadState[] } } | null;
	} | null;
}

function toBookSummary({
	covers,
	description,
	...book
}: HomeBookNode): BookSummary {
	const cover = covers.find((c) => c.isMain) ?? covers[0];
	return {
		...book,
		description: (description ?? '').slice(0, SYNOPSIS_MAX_LENGTH),
		cover: cover?.url ?? null,
		blurHash: cover?.metadata?.blurHash,
		dominantColor: cover?.metadata?.dominantColor,
	};
}

@Injectable({
	providedIn: 'root',
})
export class BookService {
	private readonly tagsService = inject(TagsService);
	private readonly platformId = inject(PLATFORM_ID);

	constructor(
		private readonly http: HttpClient,
		private readonly sensitiveContentService: SensitiveContentService,
		private readonly userTokenService: UserTokenService,
		private readonly websocketService: MqttService,
		private readonly downloadService: DownloadService,
		private readonly ngZone: NgZone,
	) {
		if (typeof window !== 'undefined') {
			this.ngZone.runOutsideAngular(() => {
				setTimeout(() => {
					try {
						if (this.userTokenService.hasValidAccessToken) {
							this.websocketService.connect();
						}
					} catch (error) {
						console.warn('Falha ao conectar WebSocket:', error);
					}
				}, 2000);
			});
		}
	}

	getBooks(options?: BookPageOptions) {
		const opts = { ...options };

		if (!opts.sensitiveContent)
			opts.sensitiveContent =
				this.sensitiveContentService.getContentAllow();

		if (!opts.excludeTags) {
			opts.excludeTags = this.tagsService.excludedTagsSignal();
		}

		if (
			!this.userTokenService.hasValidAccessToken &&
			!this.userTokenService.hasValidRefreshToken
		)
			opts.sensitiveContent = [];

		return this.http
			.get<Paginated<BookList>>('books', {
				params: { ...opts },
			})
			.pipe(
				catchError((err) => {
					if (!isPlatformBrowser(this.platformId)) {
						return of({
							data: [],
							metadata: { total: 0, page: 1, lastPage: 0 },
						} as Paginated<BookList>);
					}
					console.warn(
						'Online fetch failed, falling back to offline mode',
						err,
					);
					return this.getOfflineBooks(options);
				}),
			);
	}

	/**
	 * Fetches everything the home page needs in one GraphQL operation; the API
	 * rejects operations with more than 5 root fields.
	 *
	 * The home hands the server's shelves to the browser by itself, already
	 * trimmed, so caching the response too would only repeat them in the HTML.
	 */
	getHomeBooksData(request: HomeBooksRequest): Observable<HomeBooksData> {
		const allowed = this.sensitiveContentService.getContentAllow();
		const baseFilter = {
			order: 'DESC',
			sensitiveContent:
				allowed.length > 0 ? ['safe', ...allowed] : ['safe'],
			excludeTags: this.tagsService.excludedTagsSignal(),
		};
		const { includeShelves, continueReadingIds, readStatesOf } = request;

		const query = `
			query GetHomeBooks($includeShelves: Boolean!, $filterUpdated: BookFilterInput, $filterAdded: BookFilterInput, $hasContinueReading: Boolean!, $filterContinue: BookFilterInput, $hasReadStates: Boolean!, $readStatesOf: ID!, $readStatesLimit: Int) {
				latestUpdated: books(filter: $filterUpdated) @include(if: $includeShelves) {
					data { ...BookSummary }
				}
				recentlyAdded: books(filter: $filterAdded) @include(if: $includeShelves) {
					data { ...BookSummary }
				}
				continueReading: books(filter: $filterContinue) @include(if: $hasContinueReading) {
					data { ...BookSummary }
				}
				readStates: book(id: $readStatesOf) @include(if: $hasReadStates) {
					chapters(filter: { languageCode: "all", limit: $readStatesLimit }) {
						data { languageCode read }
					}
				}
			}
			fragment BookSummary on Book {
				id title description originalLanguageCode totalChapters updatedAt
				chaptersPerLanguage { language count }
				covers { url isMain metadata { blurHash dominantColor } }
			}
		`;

		return this.http
			.post<HomeBooksResponse>(
				'graphql',
				{
					query,
					variables: {
						includeShelves,
						filterUpdated: {
							...baseFilter,
							limit: HOME_SHELF_SIZE,
							orderBy: 'UPDATED_AT',
						},
						filterAdded: {
							...baseFilter,
							limit: HOME_SHELF_SIZE,
							orderBy: 'CREATED_AT',
						},
						hasContinueReading: continueReadingIds.length > 0,
						filterContinue: {
							...baseFilter,
							limit: Math.max(continueReadingIds.length, 1),
							ids: continueReadingIds,
						},
						hasReadStates: !!readStatesOf,
						readStatesOf: readStatesOf ?? '',
						readStatesLimit: READ_STATES_LIMIT,
					},
				},
				{ transferCache: false },
			)
			.pipe(
				map(({ data }) => {
					if (!data) {
						throw new Error('A API não retornou os livros da home');
					}
					const continueReading = (
						data.continueReading?.data ?? []
					).map(toBookSummary);
					const readStates = data.readStates?.chapters.data ?? [];

					return {
						shelves: includeShelves
							? {
									latestUpdated: (
										data.latestUpdated?.data ?? []
									).map(toBookSummary),
									recentlyAdded: (
										data.recentlyAdded?.data ?? []
									).map(toBookSummary),
								}
							: null,
						continueReading: continueReadingIds.flatMap(
							(id) =>
								continueReading.find(
									(book) => book.id === id,
								) ?? [],
						),
						// The API cuts the list without saying so.
						readStates:
							readStates.length < READ_STATES_LIMIT
								? readStates
								: [],
					};
				}),
			);
	}

	getBooksGraphQL(
		filter: BookFilterInput,
		fields: string[] = ['id', 'title', 'cover'],
	): Observable<PaginatedBookResponse> {
		const gqlFilter = { ...filter };

		// Auto-apply user preferences if not explicitly overridden
		if (!gqlFilter.sensitiveContent) {
			const allowed = this.sensitiveContentService.getContentAllow();
			gqlFilter.sensitiveContent =
				allowed.length > 0 ? ['safe', ...allowed] : ['safe'];
		}

		if (!gqlFilter.excludeTags) {
			gqlFilter.excludeTags = this.tagsService.excludedTagsSignal();
		}

		const queryFields = fields.filter((f) => f !== 'cover');
		if (fields.includes('cover')) {
			queryFields.push(
				'covers { url isMain metadata { blurHash dominantColor } }',
			);
		}

		const query = `
			query GetBooks($filter: BookFilterInput) {
				books(filter: $filter) {
					data {
						${queryFields.join('\n')}
					}
					hasNextPage
					lastPage
					nextCursor
					page
					total
				}
			}
		`;

		return this.http
			.post<{ data: { books: PaginatedBookResponse } }>('graphql', {
				query,
				variables: { filter: gqlFilter },
			})
			.pipe(
				map((response) => {
					const books = response.data.books;
					// Mapear cover, blurHash e dominantColor da capa principal para o objeto BookList
					books.data = books.data.map((b) => {
						const book =
							b as import('@models/book.models').BookList & {
								covers?: {
									isMain?: boolean;
									url?: string;
									metadata?: {
										blurHash?: string;
										dominantColor?: string;
									};
								}[];
							};
						const mainCover =
							book.covers?.find((c) => c.isMain) ||
							book.covers?.[0];
						if (mainCover) {
							book.cover = mainCover.url as string;
							if (mainCover.metadata) {
								book.blurHash = mainCover.metadata.blurHash;
								book.dominantColor =
									mainCover.metadata.dominantColor;
							}
						}
						return book as import('@models/book.models').BookList;
					});
					return books;
				}),
				catchError((err) => {
					if (!isPlatformBrowser(this.platformId)) {
						return of({
							data: [],
							page: 1,
							lastPage: 0,
							total: 0,
						} as PaginatedBookResponse);
					}
					console.warn(
						'GraphQL fetch failed, falling back to REST/Offline',
						err,
					);
					return this.getBooks({
						page: filter.page,
						limit: filter.limit,
						search: filter.search,
					}).pipe(
						map((res) => ({
							data: res.data,
							page: res.metadata.page,
							lastPage: res.metadata.lastPage,
							total: res.metadata.total,
						})),
					);
				}),
			);
	}

	/**
	 * Uses the REST list because one GraphQL field per book goes over the limit
	 * of 5 root fields, and GraphQL does not expose the sensitive content.
	 * Books the user has no access to are left out.
	 */
	getBooksByIds(ids: string[]): Observable<BookBasic[]> {
		if (ids.length === 0) return of([]);

		return this.http
			.get<Paginated<BookBasic>>('books', {
				params: { ids, limit: Math.max(ids.length, MIN_PAGE_SIZE) },
			})
			.pipe(
				map(({ data }) =>
					data.map((book) => ({
						...book,
						blurHash: book.coverMetadata?.blurHash,
						dominantColor: book.coverMetadata?.dominantColor,
					})),
				),
			);
	}

	getBooksBatchGraphQL(bookIds: string[]): Observable<BookBasic[]> {
		if (!bookIds || bookIds.length === 0) return of([]);

		const aliases = bookIds
			.map((id, index) => {
				return `book${index}: book(id: "${id}") {
				id
				title
				covers {
					url
					isMain
					metadata {
						blurHash
						dominantColor
					}
				}
			}`;
			})
			.join('\n');

		const query = `
			query GetBatchBooks {
				${aliases}
			}
		`;

		return this.http
			.post<{ data: Record<string, unknown> }>('graphql', { query })
			.pipe(
				map((response) => {
					const data = response.data;
					const books: BookBasic[] = [];
					for (const key in data) {
						if (data[key]) {
							const b = data[key];
							let cover = '';
							let blurHash = '';
							let dominantColor = '';
							const covers = (
								b as {
									covers?: {
										isMain: boolean;
										url: string;
										metadata?: ImageMetadata;
									}[];
								}
							).covers;
							const mainCover =
								covers?.find((c) => c.isMain) || covers?.[0];
							if (mainCover) {
								cover = mainCover.url;
								if (mainCover.metadata) {
									blurHash =
										mainCover.metadata.blurHash || '';
									dominantColor =
										mainCover.metadata.dominantColor || '';
								}
							}
							const bObj = b as Record<string, unknown>;
							books.push({
								id: bObj['id'] as string,
								title: bObj['title'] as string,
								cover: cover,
								blurHash: blurHash,
								dominantColor: dominantColor,
								sensitiveContent: [],
								description: '',
								publication: 0,
								scrapingStatus: ScrapingStatus.READY,
								autoUpdate: false,
								tags: [],
								totalChapters: 0,
								authors: [],
							} as BookBasic);
						}
					}
					return books;
				}),
				catchError((err) => {
					console.error('Erro na batch query GraphQL', err);
					return of([]);
				}),
			);
	}

	getOfflineBooks(
		options?: BookPageOptions,
	): Observable<Paginated<BookList>> {
		const opts = { ...options };

		return from(this.downloadService.getAllBooks()).pipe(
			map((books) => {
				let filteredBooks = books as unknown as BookBasic[];

				// 1. Filtrar por Conteúdo Sensível
				// Recarrega as preferências se estiver offline, ignorando estado do token
				const allowedContent =
					this.sensitiveContentService.getContentAllow();
				const globalExcludedTags =
					this.tagsService.excludedTagsSignal();

				filteredBooks = filteredBooks.filter((book) => {
					// Se o livro não tem conteúdo sensível, é permitido
					if (
						!book.sensitiveContent ||
						book.sensitiveContent.length === 0
					)
						return true;

					// Verifica se TODOS os conteúdos sensíveis do livro estão na lista permitida
					const isAllowed = book.sensitiveContent.every(
						(sc) =>
							allowedContent.includes(sc.name) ||
							allowedContent.includes(sc.id),
					);

					return isAllowed;
				});

				// 1.1 Filtrar por Tags Excluídas Globalmente
				if (globalExcludedTags.length > 0) {
					filteredBooks = filteredBooks.filter((book) => {
						const bookTagIds = (book.tags || []).map((t) => t.id);
						return !globalExcludedTags.some((id) =>
							bookTagIds.includes(id),
						);
					});
				}

				// 2. Filtrar por Pesquisa (Título)
				if (opts.search) {
					const term = opts.search.toLowerCase();
					filteredBooks = filteredBooks.filter((book) =>
						book.title.toLowerCase().includes(term),
					);
				}

				// 3. Filtrar por Tags
				if (opts.tags && opts.tags.length > 0) {
					filteredBooks = filteredBooks.filter((book) => {
						const tags = book.tags || [];
						const bookTagIds = tags.map((t) => t.id);
						const bookTagNames = tags.map((t) => t.name);

						const checkTag = (tag: string) =>
							bookTagIds.includes(tag) ||
							bookTagNames.includes(tag);

						if (opts.tagsLogic === 'or') {
							return opts.tags?.some(checkTag);
						}
						return opts.tags?.every(checkTag);
					});
				}

				// Mapear para BookList
				const data: BookList[] = filteredBooks.map((book) => ({
					id: book.id,
					title: book.title,
					tags: book.tags || [],
					cover:
						(book as unknown as Record<string, unknown>)[
							'cover'
						] instanceof Blob
							? URL.createObjectURL(
									(
										book as unknown as Record<
											string,
											unknown
										>
									)['cover'] as Blob,
								)
							: typeof (
										book as unknown as Record<
											string,
											unknown
										>
									)['cover'] === 'string'
								? ((book as unknown as Record<string, unknown>)[
										'cover'
									] as string)
								: '',
					description: book.description,
					scrapingStatus: ScrapingStatus.READY, // Livros offline estão sempre "prontos"
				}));

				// Simular paginação (retornando tudo por enquanto ou implementando slice se necessário)
				// Para offline, geralmente retorna tudo ou aplica paginação simples em memória
				const page = opts.page || 1;
				const limit = opts.limit || 50;
				const start = (page - 1) * limit;
				const end = start + limit;

				return {
					data: data.slice(start, end),
					metadata: {
						total: data.length,
						page: page,
						lastPage: Math.ceil(data.length / limit),
					},
				};
			}),
		);
	}

	getBook(id: string) {
		return this.http.get<BookBasic>(`books/${id}`);
	}

	getChapters(bookId: string, options?: ChapterCursorOptions) {
		const params: {
			cursor?: string;
			limit?: number;
			order?: string;
			languageCode?: string;
		} = {};

		if (options?.cursor) {
			params.cursor = options.cursor;
		}

		if (options?.limit) {
			params.limit = options.limit;
		}

		if (options?.order) {
			params.order = options.order;
		}

		if (options?.languageCode) {
			params.languageCode = options.languageCode;
		}

		return this.http.get<ChapterCursorPage>(`books/${bookId}/chapters`, {
			params,
		});
	}

	getAllChapters(bookId: string, limit = 200): Observable<Chapterlist[]> {
		return from(this.loadAllChapters(bookId, limit));
	}

	private async loadAllChapters(
		bookId: string,
		limit: number,
	): Promise<Chapterlist[]> {
		const allChapters: Chapterlist[] = [];
		let cursor: string | undefined;
		let hasNextPage = true;

		while (hasNextPage) {
			const page = await firstValueFrom(
				this.getChapters(bookId, { cursor, limit }),
			);
			allChapters.push(...page.data);
			hasNextPage = page.hasNextPage;
			cursor = page.nextCursor ?? undefined;
		}

		return allChapters;
	}

	getCovers(bookId: string) {
		return this.http.get<Cover[]>(`books/${bookId}/covers`);
	}

	selectCover(bookId: string, coverId: string) {
		return this.http.patch<Book>(
			`books/${bookId}/covers/${coverId}/selected`,
			{},
		);
	}

	updateCover(bookId: string, coverId: string, data: { title: string }) {
		return this.http.patch<Cover>(
			`books/${bookId}/covers/${coverId}`,
			data,
		);
	}

	orderCovers(bookId: string, covers: { id: string; index: number }[]) {
		return this.http.patch<void>(`books/${bookId}/covers/order`, covers);
	}

	uploadCover(bookId: string, file: File, title?: string) {
		const formData = new FormData();
		formData.append('file', file);
		if (title) {
			formData.append('title', title);
		}
		return this.http.post<Cover>(`books/${bookId}/covers/upload`, formData);
	}

	replaceCoverImage(
		bookId: string,
		coverId: string,
		file: File,
		title?: string,
	) {
		const formData = new FormData();
		formData.append('file', file);
		if (title) {
			formData.append('title', title);
		}
		return this.http.patch<Cover>(
			`books/${bookId}/covers/${coverId}/image`,
			formData,
		);
	}

	deleteCover(bookId: string, coverId: string) {
		return this.http.delete<void>(`books/${bookId}/covers/${coverId}`);
	}

	scrapeCover(bookId: string, url: string, title?: string) {
		return this.http.post<void>(`books/${bookId}/covers/scrape`, {
			url,
			title,
		});
	}

	getInfo(bookId: string) {
		return this.http.get<BookDetail>(`books/${bookId}/infos`);
	}

	updateBook(bookId: string, data: UpdateBookDto) {
		return this.http.patch<Book>(`books/${bookId}`, data);
	}

	fixBook(id: string) {
		return this.http.patch<Book>(`books/${id}/fix`, {});
	}

	fixCover(bookId: string, coverId: string) {
		return this.http.patch<void>(
			`books/${bookId}/covers/${coverId}/fix`,
			{},
		);
	}

	fixAllCovers(bookId: string) {
		return this.http.patch<void>(`books/${bookId}/covers/fix`, {});
	}

	resetBook(id: string) {
		return this.http.patch<Book>(`books/${id}/reset`, {});
	}

	checkUpdates(id: string) {
		return this.http.post<{ message: string; bookId: string }>(
			`books/${id}/check-updates`,
			{},
		);
	}

	toggleAutoUpdate(id: string, enabled: boolean) {
		return this.http.patch<{
			id: string;
			title: string;
			autoUpdate: boolean;
		}>(`books/${id}/auto-update`, { enabled });
	}

	/**
	 * Retorna os observables do WebSocket para eventos em tempo real
	 */
	getWebsocketService() {
		return this.websocketService;
	}

	/**
	 * Observa eventos de um livro específico
	 */
	watchBook(bookId: string) {
		return this.websocketService.watchBook(bookId);
	}

	/**
	 * Faz download de um livro usando Fetch API com streaming real
	 * Processa chunks à medida que chegam, evitando OOM em arquivos grandes (>900MB)
	 * @param bookId ID do livro
	 * @param format Formato do download (images ou pdfs)
	 * @param chapterIds IDs dos capítulos (opcional, vazio = todos)
	 * @returns Observable que emite eventos de progresso e o blob final
	 */
	downloadBook(
		bookId: string,
		format: 'images' | 'pdfs',
		chapterIds?: string[],
	): Observable<{
		progress?: number;
		loaded?: number;
		total?: number;
		blob?: Blob;
	}> {
		return new Observable((observer) => {
			// Usar token do UserTokenService (mesma lógica do interceptor)
			const token = this.userTokenService.accessToken;

			// Construir URL completa usando environment (mesma lógica do interceptor)
			const baseUrl =
				environment.apiURL || `${window.location.origin}/api`;
			const url = `${baseUrl.replace(/\/+$/, '')}/books/${bookId}/download`;

			console.log('Fetch download URL:', url);

			fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					...(token ? { Authorization: `Bearer ${token}` } : {}),
				},
				body: JSON.stringify({
					chapterIds: chapterIds || [],
					format: format === 'pdfs' ? 'pdfs' : 'images',
				}),
			})
				.then((response) => {
					if (!response.ok) {
						throw new Error(
							`HTTP ${response.status}: ${response.statusText}`,
						);
					}

					// Extrair Content-Length para progresso
					const contentLength =
						response.headers.get('Content-Length');
					const total = contentLength
						? Number.parseInt(contentLength, 10)
						: 0;

					if (!response.body) {
						throw new Error('ReadableStream não suportado');
					}

					const reader = response.body.getReader();
					const chunks: Uint8Array<ArrayBuffer>[] = [];
					let loaded = 0;

					// Função recursiva para ler chunks
					const readChunk = (): Promise<void> => {
						return reader.read().then(({ done, value }) => {
							if (done) {
								// Stream completo - montar blob
								const blob = new Blob(chunks, {
									type: 'application/zip',
								});
								observer.next({
									blob,
									progress: 100,
									loaded,
									total,
								});
								observer.complete();
								return;
							}

							if (value) {
								// Chunk recebido
								chunks.push(value as Uint8Array<ArrayBuffer>);
								loaded += value.length;
							}

							// Emitir progresso
							const progress =
								total > 0
									? Math.round((loaded / total) * 100)
									: 0;
							observer.next({ progress, loaded, total });

							// Continuar lendo
							return readChunk();
						});
					};

					return readChunk();
				})
				.catch((error) => {
					console.error('Fetch streaming error:', error);
					observer.error(error);
				});
		});
	}

	randomBook(options: BookPageOptions = {}) {
		const opts = { ...options };
		if (!opts.sensitiveContent)
			opts.sensitiveContent =
				this.sensitiveContentService.getContentAllow();
		if (
			!this.userTokenService.hasValidAccessToken &&
			!this.userTokenService.hasValidRefreshToken
		)
			opts.sensitiveContent = [];
		return this.http.get<{ id: string }>('books/random', {
			params: { ...opts },
		});
	}

	/**
	 * Verifica se já existe um livro com o título informado ou títulos alternativos.
	 */
	checkBookTitle(
		title: string,
		alternativeTitles?: string[],
	): Observable<BookTitleCheckResult> {
		const params: Record<string, string> = {};
		if (alternativeTitles && alternativeTitles.length > 0) {
			params['alternativeTitles'] = alternativeTitles.join(',');
		}
		return this.http.get<BookTitleCheckResult>(
			`books/check-title/${title}`,
			{
				params,
			},
		);
	}
}
