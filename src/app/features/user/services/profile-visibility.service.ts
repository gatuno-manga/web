import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, map, Observable, reduce } from 'rxjs';

export type VisibilityKind = 'collections' | 'saved-pages';

export interface VisibilityItem {
	id: string;
	title: string;
	detail: string;
	imageUrl: string | null;
	isPublic: boolean;
}

interface CollectionResponse {
	id: string;
	ownerId: string;
	title: string;
	coverUrl: string | null;
	visibility: 'PRIVATE' | 'PUBLIC' | 'SHARED';
	books: string[];
}

interface CollectionsPage {
	data: CollectionResponse[];
	nextCursor?: string | null;
	hasNextPage?: boolean;
}

interface SavedPageResponse {
	id: string;
	isPublic: boolean;
	page?: { index: number | string; path: string };
	chapter?: { index: number | string };
	book?: { title: string };
}

/** What other people see in the public profile. */
@Injectable({
	providedIn: 'root',
})
export class ProfileVisibilityService {
	private readonly http = inject(HttpClient);

	getItems(
		kind: VisibilityKind,
		userId: string,
	): Observable<VisibilityItem[]> {
		return kind === 'collections'
			? this.getCollections(userId)
			: this.getSavedPages();
	}

	setPublic(
		kind: VisibilityKind,
		id: string,
		isPublic: boolean,
	): Observable<unknown> {
		return kind === 'collections'
			? this.http.put(`collections/${id}`, { isPublic })
			: this.http.patch(`users/me/saved-pages/${id}/visibility`, {
					isPublic,
				});
	}

	private getCollections(userId: string): Observable<VisibilityItem[]> {
		const getPage = (cursor?: string) =>
			this.http.get<CollectionsPage>('collections', {
				params: { limit: 100, ...(cursor && { cursor }) },
			});

		return getPage().pipe(
			expand((page) =>
				page.hasNextPage && page.nextCursor
					? getPage(page.nextCursor)
					: EMPTY,
			),
			reduce<CollectionsPage, CollectionResponse[]>(
				(all, page) => [...all, ...page.data],
				[],
			),
			map((collections) =>
				collections
					// Only the owner may change who sees a collection. The API only
					// takes public or not, so a shared one would come back private.
					.filter(
						(collection) =>
							collection.ownerId === userId &&
							collection.visibility !== 'SHARED',
					)
					.map((collection) => ({
						id: collection.id,
						title: collection.title,
						detail:
							collection.books.length === 1
								? '1 livro'
								: `${collection.books.length} livros`,
						imageUrl: collection.coverUrl,
						isPublic: collection.visibility === 'PUBLIC',
					})),
			),
		);
	}

	private getSavedPages(): Observable<VisibilityItem[]> {
		return this.http
			.get<{ data: SavedPageResponse[] }>('users/me/saved-pages')
			.pipe(
				map(({ data }) =>
					data.map((saved) => ({
						id: saved.id,
						title: saved.book?.title ?? 'Livro sem título',
						detail: [
							saved.chapter && `Cap. ${saved.chapter.index}`,
							saved.page && `Pág. ${saved.page.index}`,
						]
							.filter(Boolean)
							.join(' · '),
						imageUrl: saved.page?.path ?? null,
						isPublic: saved.isPublic,
					})),
				),
			);
	}
}
