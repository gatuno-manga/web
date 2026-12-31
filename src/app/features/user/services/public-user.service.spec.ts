import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BookService } from '@features/books/services/book.service';
import { BookBasic } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { Mock } from 'vitest';
import { PublicUserBundle, PublicUserService } from './public-user.service';

describe('PublicUserService', () => {
	let service: PublicUserService;
	let http: HttpTestingController;
	let getBooksByIds: Mock;

	beforeEach(() => {
		getBooksByIds = vi
			.fn()
			.mockName('getBooksByIds')
			.mockImplementation((ids: string[]) =>
				of(
					ids.map(
						(id) => ({ id, cover: `/${id}.webp` }) as BookBasic,
					),
				),
			);
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [{ provide: BookService, useValue: { getBooksByIds } }],
		});
		service = TestBed.inject(PublicUserService);
		http = TestBed.inject(HttpTestingController);
	});

	const collection = (
		id: string,
		books: string[],
		coverUrl: string | null = null,
	) => ({
		id,
		title: `Coleção ${id}`,
		description: null,
		coverUrl,
		books,
		createdAt: '',
		updatedAt: '',
	});

	const load = (collections: ReturnType<typeof collection>[]) => {
		let bundle: PublicUserBundle | undefined;
		service.getPublicUserBundle('u1').subscribe((result) => {
			bundle = result;
		});
		http.expectOne('users/u1/public/profile').flush({
			data: { id: 'u1', userName: 'marina' },
		});
		http.expectOne('users/u1/public/saved-pages').flush({ data: [] });
		http.expectOne('users/u1/public/collections').flush({
			data: collections,
		});
		return bundle;
	};

	it('looks up the covers of all the collections in one request', () => {
		const bundle = load([
			collection('a', ['1', '2', '3', '4', '5']),
			collection('b', ['2', '6']),
		]);

		expect(vi.mocked(getBooksByIds).mock.calls).toEqual([
			[['1', '2', '3', '4', '6']],
		]);
		expect(bundle?.collections).toEqual([
			{
				id: 'a',
				title: 'Coleção a',
				bookCount: 5,
				covers: ['/1.webp', '/2.webp', '/3.webp', '/4.webp'],
			},
			{
				id: 'b',
				title: 'Coleção b',
				bookCount: 2,
				covers: ['/2.webp', '/6.webp'],
			},
		]);
	});

	it('prefers the cover that the owner chose', () => {
		const bundle = load([collection('a', ['1', '2'], '/chosen.webp')]);

		expect(getBooksByIds).toHaveBeenCalledTimes(1);

		expect(getBooksByIds).toHaveBeenCalledWith([]);
		expect(bundle?.collections[0].covers).toEqual(['/chosen.webp']);
	});

	it('counts the books that the visitor may not see, without their covers', () => {
		getBooksByIds.mockReturnValue(
			of([{ id: '2', cover: '/2.webp' } as BookBasic]),
		);

		const bundle = load([collection('a', ['1', '2'])]);

		expect(bundle?.collections[0].bookCount).toBe(2);
		expect(bundle?.collections[0].covers).toEqual(['/2.webp']);
	});

	it('still shows the profile when the covers cannot be loaded', () => {
		getBooksByIds.mockReturnValue(throwError(() => new Error('offline')));

		const bundle = load([collection('a', ['1'])]);

		expect(bundle?.collections[0].covers).toEqual([]);
	});
});
