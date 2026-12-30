import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
	ProfileVisibilityService,
	VisibilityItem,
} from './profile-visibility.service';

describe('ProfileVisibilityService', () => {
	let service: ProfileVisibilityService;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		service = TestBed.inject(ProfileVisibilityService);
		http = TestBed.inject(HttpTestingController);
	});
	afterEach(() => http.verify());

	const collection = (id: string, ownerId: string, visibility: string) => ({
		id,
		ownerId,
		title: id,
		coverUrl: null,
		visibility,
		books: ['b1'],
	});

	it('reads every page and leaves out what is shared or belongs to other people', () => {
		let items: VisibilityItem[] = [];
		service.getItems('collections', 'me').subscribe((all) => (items = all));

		http.expectOne((req) => !req.params.has('cursor')).flush({
			data: [
				collection('a', 'me', 'PUBLIC'),
				collection('b', 'other', 'PUBLIC'),
			],
			hasNextPage: true,
			nextCursor: 'next',
		});
		http.expectOne((req) => req.params.get('cursor') === 'next').flush({
			data: [
				collection('c', 'me', 'PRIVATE'),
				collection('d', 'me', 'SHARED'),
			],
			hasNextPage: false,
		});

		expect(items.map(({ id, isPublic }) => ({ id, isPublic }))).toEqual([
			{ id: 'a', isPublic: true },
			{ id: 'c', isPublic: false },
		]);
		expect(items[0].detail).toBe('1 livro');
	});

	it('describes a saved page by its book, chapter and page', () => {
		let items: VisibilityItem[] = [];
		service.getItems('saved-pages', 'me').subscribe((all) => (items = all));
		http.expectOne('users/me/saved-pages').flush({
			data: [
				{
					id: 'p',
					isPublic: true,
					page: { index: 12, path: '/p.webp' },
					chapter: { index: 118 },
					book: { title: 'Lâmina Rubra' },
				},
			],
		});

		expect(items).toEqual([
			{
				id: 'p',
				title: 'Lâmina Rubra',
				detail: 'Cap. 118 · Pág. 12',
				imageUrl: '/p.webp',
				isPublic: true,
			},
		]);
	});

	it('changes each kind in its own endpoint', () => {
		service.setPublic('collections', 'a', true).subscribe();
		service.setPublic('saved-pages', 'p', false).subscribe();

		const put = http.expectOne('collections/a').request;
		expect([put.method, put.body]).toEqual(['PUT', { isPublic: true }]);
		const patch = http.expectOne(
			'users/me/saved-pages/p/visibility',
		).request;
		expect([patch.method, patch.body]).toEqual([
			'PATCH',
			{ isPublic: false },
		]);
	});
});
