import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { BookList, ImageMetadata } from '@models/book.models';
import {
	AddBookToCollectionDto,
	Collection,
	CreateCollectionDto,
	LibraryCollection,
	PublicCollection,
	ShareCollectionDto,
} from '@models/collection.models';
import { catchError, map, Observable, of, switchMap, tap } from 'rxjs';
import { BookService } from './book.service';

const FAVORITES_ID = 'favorites';
const COVERS_PER_COLLECTION = 4;
/** Smallest `limit` the REST lists accept. */
const MIN_PAGE_SIZE = 5;

const LIBRARY_QUERY = `
	query GetLibrary {
		myCollections(limit: 50) {
			data {
				id ownerId title description visibility coverUrl books
				bookCovers(limit: ${COVERS_PER_COLLECTION}) { ...Cover }
			}
		}
		myFavorites(limit: 50) {
			data { book { id covers { ...Cover } } }
		}
	}
	fragment Cover on Cover {
		thumbnailUrl isMain metadata { blurHash dominantColor }
	}
`;

@Injectable({
	providedIn: 'root',
})
export class CollectionService {
	private readonly http = inject(HttpClient);
	private readonly bookService = inject(BookService);

	// Estado local para as coleções do usuário logado
	private readonly myCollectionsSignal = signal<Collection[]>([]);
	readonly myCollections = this.myCollectionsSignal.asReadonly();

	/**
	 * Busca as coleções do usuário atual e atualiza o sinal de estado.
	 */
	getMyCollections(): Observable<Collection[]> {
		return this.http
			.get<Collection[] | { data: Collection[] }>('collections')
			.pipe(
				map((response: Collection[] | { data: Collection[] }) => {
					if (Array.isArray(response)) return response;
					return response?.data || [];
				}),
				tap((collections) => {
					this.myCollectionsSignal.set(collections);
				}),
			);
	}

	/**
	 * Cria uma nova coleção.
	 */
	createCollection(data: CreateCollectionDto): Observable<Collection> {
		if (!data.id) {
			data.id = crypto.randomUUID();
		}

		return this.http
			.post<Collection | { data: Collection }>('collections', data)
			.pipe(
				map((response: Collection | { data: Collection }) => {
					const resData =
						'data' in response ? response.data : response;
					return resData?.id
						? resData
						: ({
								id: data.id,
								title: data.title,
								description: data.description,
								isPublic: false,
								ownerId: 'me',
								books: [],
								bookCount: 0,
								createdAt: new Date().toISOString(),
								updatedAt: new Date().toISOString(),
							} as Collection);
				}),
				tap((newCollection: Collection) => {
					this.myCollectionsSignal.update((current) => {
						const arr = Array.isArray(current) ? current : [];
						return [newCollection, ...arr];
					});
				}),
			);
	}

	/**
	 * Adiciona um livro a uma coleção existente.
	 */
	addBookToCollection(
		collectionId: string,
		data: AddBookToCollectionDto,
	): Observable<void> {
		return this.http.post<void>(`collections/${collectionId}/books`, data);
	}

	/**
	 * Compartilha uma coleção com outro usuário (colaborador).
	 */
	shareCollection(
		collectionId: string,
		data: ShareCollectionDto,
	): Observable<void> {
		return this.http.post<void>(`collections/${collectionId}/share`, data);
	}

	/**
	 * Favorites and collections of the logged user, with the covers of the first
	 * books and only the ids of all of them.
	 */
	getLibrary(): Observable<LibraryCollection[]> {
		return this.http
			.post<LibraryResponse>('graphql', { query: LIBRARY_QUERY })
			.pipe(
				map(({ data }) => {
					// GraphQL answers 200 even when it refuses the query.
					if (!data) throw new Error('GraphQL returned no library');

					const favorites = data.myFavorites.data.flatMap(
						({ book }) => book ?? [],
					);
					return [
						{
							id: FAVORITES_ID,
							title: 'Favoritos',
							isFavorites: true,
							isPublic: false,
							bookIds: favorites.map((book) => book.id),
							...summarizeCovers(
								favorites
									.slice(0, COVERS_PER_COLLECTION)
									.map((book) => book.covers),
							),
						},
						...data.myCollections.data.map(toLibraryCollection),
					];
				}),
			);
	}

	/**
	 * Finds a public collection among the ones of its owner, because the API has
	 * no endpoint for a single one. Null when it is private or was deleted.
	 */
	getPublicCollection(
		ownerId: string,
		collectionId: string,
	): Observable<PublicCollection | null> {
		const base = `users/${ownerId}/public`;

		return this.http
			.get<{ data: PublicCollectionNode[] }>(`${base}/collections`)
			.pipe(
				switchMap(({ data }) => {
					const found = data.find(({ id }) => id === collectionId);
					if (!found) return of(null);

					return this.http
						.get<{ data: { userName: string } }>(`${base}/profile`)
						.pipe(
							map(({ data: owner }) => owner.userName),
							catchError(() => of(undefined)),
							map((ownerName) => ({
								id: found.id,
								title: found.title,
								description: found.description,
								coverUrl: found.coverUrl,
								bookIds: found.books,
								ownerName,
							})),
						);
				}),
			);
	}

	/** Books of a collection, in its order, without the ones the reader filters out. */
	getCollectionBooks(ids: string[]): Observable<BookList[]> {
		if (ids.length === 0) return of([]);

		return this.bookService
			.getBooks({ ids, limit: Math.max(ids.length, MIN_PAGE_SIZE) })
			.pipe(
				map(({ data }) =>
					data
						.map((book) => ({
							...book,
							dominantColor:
								book.dominantColor ??
								book.coverMetadata?.dominantColor,
						}))
						.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)),
				),
			);
	}

	/**
	 * Deleta uma coleção.
	 */
	deleteCollection(collectionId: string): Observable<void> {
		return this.http.delete<void>(`collections/${collectionId}`).pipe(
			tap(() => {
				this.myCollectionsSignal.update((current) =>
					current.filter((c) => c.id !== collectionId),
				);
			}),
		);
	}

	/**
	 * Atualiza uma coleção.
	 */
	updateCollection(
		collectionId: string,
		data: Partial<CreateCollectionDto>,
	): Observable<Collection> {
		return this.http
			.put<Collection | { data: Collection }>(
				`collections/${collectionId}`,
				data,
			)
			.pipe(
				map((response: Collection | { data: Collection }) => {
					return 'data' in response ? response.data : response;
				}),
				tap((updatedCollection: Collection) => {
					this.myCollectionsSignal.update((current) =>
						current.map((c) =>
							c.id === collectionId ? updatedCollection : c,
						),
					);
				}),
			);
	}

	/**
	 * Upload da capa da coleção.
	 */
	uploadCover(
		collectionId: string,
		file: File,
	): Observable<{ message: string }> {
		const formData = new FormData();
		formData.append('file', file);
		return this.http.post<{ message: string }>(
			`collections/${collectionId}/cover/upload`,
			formData,
		);
	}
}

type CoverNode = {
	thumbnailUrl: string;
	isMain: boolean;
	metadata?: Pick<ImageMetadata, 'blurHash' | 'dominantColor'> | null;
};

interface LibraryNode {
	id: string;
	ownerId: string;
	title: string;
	description: string | null;
	visibility: string;
	coverUrl: string | null;
	books: string[];
	bookCovers: CoverNode[][];
}

interface LibraryResponse {
	data: {
		myFavorites: {
			data: { book: { id: string; covers: CoverNode[] } | null }[];
		};
		myCollections: { data: LibraryNode[] };
	} | null;
}

interface PublicCollectionNode {
	id: string;
	title: string;
	description: string | null;
	coverUrl: string | null;
	books: string[];
}

function toLibraryCollection(node: LibraryNode): LibraryCollection {
	const summary = summarizeCovers(node.bookCovers);
	return {
		id: node.id,
		ownerId: node.ownerId,
		title: node.title,
		description: node.description,
		isPublic: node.visibility === 'PUBLIC',
		bookIds: node.books,
		...summary,
		covers: node.coverUrl ? [node.coverUrl] : summary.covers,
	};
}

function summarizeCovers(
	covers: CoverNode[][],
): Pick<LibraryCollection, 'covers' | 'blurHash' | 'dominantColor'> {
	const main = covers.flatMap(
		(options) => options.find((cover) => cover.isMain) ?? options[0] ?? [],
	);
	return {
		covers: main.map((cover) => cover.thumbnailUrl),
		blurHash: main[0]?.metadata?.blurHash,
		dominantColor: main[0]?.metadata?.dominantColor,
	};
}
