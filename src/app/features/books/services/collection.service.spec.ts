import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BookList } from '@models/book.models';
import { LibraryCollection, PublicCollection } from '@models/collection.models';
import { of } from 'rxjs';
import type { Mock } from 'vitest';
import { BookService } from './book.service';
import { CollectionService } from './collection.service';

const cover = (thumbnailUrl: string, isMain = true) => ({
	thumbnailUrl,
	isMain,
	metadata: { blurHash: `hash of ${thumbnailUrl}`, dominantColor: '#123456' },
});

describe('CollectionService', () => {
	let service: CollectionService;
	let http: HttpTestingController;
	let getOnlineBooks: Mock;

	beforeEach(() => {
		getOnlineBooks = vi.fn().mockName('getOnlineBooks');
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				{ provide: BookService, useValue: { getOnlineBooks } },
			],
		});
		service = TestBed.inject(CollectionService);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	describe('getLibrary', () => {
		const answer = {
			data: {
				myFavorites: {
					data: [
						{ book: null },
						{
							book: {
								id: 'a',
								covers: [cover('other', false), cover('main')],
							},
						},
						{ book: { id: 'b', covers: [] } },
					],
				},
				myCollections: {
					data: [
						{
							id: 'c',
							ownerId: 'me',
							title: 'Romance',
							description: null,
							visibility: 'PUBLIC',
							coverUrl: null,
							books: ['x', 'y'],
							bookCovers: [[cover('x')], [cover('y')]],
						},
					],
				},
			},
		};

		it('lists the favorites first, counting books that have no cover', () => {
			let library: LibraryCollection[] = [];
			service.getLibrary().subscribe((value) => {
				library = value;
			});
			http.expectOne('graphql').flush(answer);

			expect(library[0]).toEqual(
				expect.objectContaining({
					isFavorites: true,
					isPublic: false,
					bookIds: ['a', 'b'],
					covers: ['main'],
					blurHash: 'hash of main',
				}),
			);
			expect(library[1]).toEqual(
				expect.objectContaining({
					id: 'c',
					isPublic: true,
					bookIds: ['x', 'y'],
					covers: ['x', 'y'],
				}),
			);
		});

		it('fails when GraphQL refuses the query with a 200', () => {
			const onError = vi.fn().mockName('error');
			service.getLibrary().subscribe({ error: onError });
			http.expectOne('graphql').flush({ data: null, errors: [{}] });

			expect(onError).toHaveBeenCalled();
		});
	});

	describe('getPublicCollection', () => {
		const url = 'users/owner/public';
		const romance = {
			id: 'c',
			title: 'Romance',
			description: 'Doces',
			coverUrl: null,
			books: ['x'],
		};

		function find(id: string) {
			let found: PublicCollection | null | undefined;
			service.getPublicCollection('owner', id).subscribe((value) => {
				found = value;
			});
			http.expectOne(`${url}/collections`).flush({ data: [romance] });
			return () => found;
		}

		it('finds the collection and the name of its owner', () => {
			const found = find('c');
			http.expectOne(`${url}/profile`).flush({
				data: { userName: 'luna' },
			});

			expect(found()).toEqual({
				id: 'c',
				title: 'Romance',
				description: 'Doces',
				coverUrl: null,
				bookIds: ['x'],
				ownerName: 'luna',
			});
		});

		it('is null when the owner does not show it anymore', () => {
			expect(find('private')()).toBeNull();
		});

		it('still opens without the name of the owner', () => {
			const found = find('c');
			http.expectOne(`${url}/profile`).flush(null, {
				status: 500,
				statusText: 'Error',
			});

			expect(found()).toEqual(
				expect.objectContaining({ id: 'c', ownerName: undefined }),
			);
		});
	});

	describe('getCollectionBooks', () => {
		it('brings every book, in the order of the collection', () => {
			const ids = Array.from({ length: 30 }, (_, index) => `${index}`);
			getOnlineBooks.mockReturnValue(
				of({ data: [...ids].reverse().map((id) => ({ id })) }),
			);

			let books: BookList[] = [];
			service.getCollectionBooks(ids).subscribe((value) => {
				books = value;
			});

			expect(books.map(({ id }) => id)).toEqual(ids);
			expect(vi.mocked(getOnlineBooks).mock.lastCall![0].limit).toBe(30);
		});

		it('does not ask the API for the books of an empty collection', () => {
			let books: BookList[] | undefined;
			service.getCollectionBooks([]).subscribe((value) => {
				books = value;
			});

			expect(books).toEqual([]);
			expect(getOnlineBooks).not.toHaveBeenCalled();
		});
	});
});
