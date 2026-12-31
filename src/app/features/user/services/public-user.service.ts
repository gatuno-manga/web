import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { BookService } from '@features/books/services/book.service';
import {
	PublicUserCollection,
	PublicUserProfile,
	PublicUserSavedPage,
} from '@models/public-user.models';
import { catchError, forkJoin, map, Observable, of, switchMap } from 'rxjs';

const COVERS_PER_COLLECTION = 4;

export interface PublicCollection {
	id: string;
	title: string;
	bookCount: number;
	covers: string[];
}

export interface PublicUserBundle {
	profile: PublicUserProfile;
	collections: PublicCollection[];
	savedPages: PublicUserSavedPage[];
}

@Injectable({
	providedIn: 'root',
})
export class PublicUserService {
	private readonly http = inject(HttpClient);
	private readonly bookService = inject(BookService);

	getPublicUserBundle(userId: string): Observable<PublicUserBundle> {
		return forkJoin({
			profile: this.getPublic<PublicUserProfile>(userId, 'profile'),
			collections: this.getPublic<PublicUserCollection[]>(
				userId,
				'collections',
			).pipe(switchMap((collections) => this.withCovers(collections))),
			savedPages: this.getPublic<PublicUserSavedPage[]>(
				userId,
				'saved-pages',
			),
		});
	}

	private getPublic<T>(userId: string, resource: string): Observable<T> {
		return this.http
			.get<{ data: T }>(`users/${userId}/public/${resource}`)
			.pipe(map(({ data }) => data));
	}

	/**
	 * The covers come from the book list, which leaves out the books that the
	 * visitor may not see. A collection without them is still worth showing.
	 */
	private withCovers(
		collections: PublicUserCollection[],
	): Observable<PublicCollection[]> {
		const shown = ({ coverUrl, books }: PublicUserCollection) =>
			coverUrl ? [] : books.slice(0, COVERS_PER_COLLECTION);
		const ids = [...new Set(collections.flatMap(shown))];

		return this.bookService.getBooksByIds(ids).pipe(
			catchError(() => of([])),
			map((books) => {
				const covers = new Map(
					books.map((book) => [book.id, book.cover]),
				);
				return collections.map((collection) => ({
					id: collection.id,
					title: collection.title,
					bookCount: collection.books.length,
					covers: collection.coverUrl
						? [collection.coverUrl]
						: shown(collection).flatMap(
								(id) => covers.get(id) || [],
							),
				}));
			}),
		);
	}
}
