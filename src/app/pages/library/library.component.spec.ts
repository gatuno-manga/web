import { Location } from '@angular/common';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { CollectionEditData } from '@ui/molecules/notification/custom-components/collection-edit-modal/collection-edit-modal.component';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import type { Mock } from 'vitest';
import { LibraryComponent } from './library.component';

const cover = (thumbnailUrl: string) => ({ thumbnailUrl, isMain: true });

const romance = {
	id: 'romance',
	ownerId: 'me',
	title: 'Romance',
	description: null,
	visibility: 'PRIVATE',
	coverUrl: null,
	books: ['x', 'y'],
	bookCovers: [[cover('/x_w300.webp')]],
};
const terror = {
	...romance,
	id: 'terror',
	title: 'Terror',
	visibility: 'PUBLIC',
	books: [],
	bookCovers: [],
};

describe('LibraryComponent', () => {
	let http: HttpTestingController;
	let harness: RouterTestingHarness;
	let notifications: NotificationService;

	const page = () => harness.fixture.nativeElement as HTMLElement;
	const names = () =>
		Array.from(page().querySelectorAll('app-collection-card h3'), (name) =>
			name.textContent?.trim(),
		);
	const heading = () => page().querySelector('h1')?.textContent;
	const settle = async () => {
		await harness.fixture.whenStable();
		harness.detectChanges();
	};

	async function start(url: string) {
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [
				provideHttpClientTesting(),
				provideRouter([
					{ path: 'library', component: LibraryComponent },
				]),
			],
		});
		http = TestBed.inject(HttpTestingController);
		notifications = TestBed.inject(NotificationService);
		harness = await RouterTestingHarness.create(url);
	}

	function answerWithLibrary(collections: object[]) {
		http.expectOne('graphql').flush({
			data: {
				myFavorites: {
					data: [
						{ book: { id: 'a', covers: [cover('/a_w300.webp')] } },
					],
				},
				myCollections: { data: collections },
			},
		});
	}

	async function open(
		url: string,
		collections: object[] = [romance, terror],
	) {
		await start(url);
		answerWithLibrary(collections);
		await settle();
	}

	function answerWithBooks(ids: string[]) {
		http.expectOne(({ url }) => url === 'books').flush({
			data: ids.map((id) => ({ id, title: id, cover: '/cover.webp' })),
		});
	}

	function choose(collection: string, action: string) {
		page()
			.querySelector<HTMLElement>(
				`[aria-label="Opções de ${collection}"]`,
			)
			?.click();
		TestBed.inject(ContextMenuService)
			.state()
			.items.find(({ label }) => label === action)
			?.action?.();
	}

	function confirmDelete() {
		notifications
			.modal()
			?.buttons.find(({ label }) => label === 'Excluir')
			?.callback?.();
	}

	it('shows the thumbnails of favorites and collections', async () => {
		await open('/library');

		expect(names()).toEqual(['Favoritos', 'Romance', 'Terror']);
		expect(
			Array.from(
				page().querySelectorAll('app-collection-cover img'),
				(i) => i.getAttribute('src'),
			),
		).toEqual(['/a_w300.webp', '/x_w300.webp']);
	});

	it('does not offer to edit or delete the favorites', async () => {
		await open('/library');

		expect(
			page().querySelector('[aria-label^="Opções de"]'),
		).not.toBeNull();
		expect(
			page().querySelector('[aria-label="Opções de Favoritos"]'),
		).toBeNull();
	});

	it('tells how to make a collection while there is none', async () => {
		await open('/library', []);

		expect(page().textContent).toContain('Para criar uma coleção');
	});

	it('loads the library again after a failure', async () => {
		await start('/library');
		// GraphQL answers 200 even when it refuses the query.
		http.expectOne('graphql').flush({ data: null });
		await settle();

		page().querySelector<HTMLElement>('app-button')?.click();
		answerWithLibrary([romance]);
		await settle();

		expect(names()).toEqual(['Favoritos', 'Romance']);
	});

	it('keeps the open collection in the address, for a reload', async () => {
		await open('/library?collection=romance');
		answerWithBooks(['x', 'y']);
		await settle();

		expect(heading()).toBe('Romance');
		expect(page().querySelectorAll('app-book-card').length).toBe(2);
	});

	it('does not take a failure for a collection without books', async () => {
		await open('/library?collection=romance');
		http.expectOne(({ url }) => url === 'books').flush(null, {
			status: 500,
			statusText: 'Error',
		});
		await settle();
		expect(page().textContent).toContain(
			'Não foi possível carregar os livros desta coleção.',
		);

		page().querySelector<HTMLElement>('app-button')?.click();
		answerWithBooks(['x']);
		await settle();

		expect(page().querySelectorAll('app-book-card').length).toBe(1);
	});

	it('goes back to the library without leaving the collection in the history', async () => {
		await open('/library');
		page()
			.querySelectorAll<HTMLElement>('app-collection-card a')[2]
			.click();
		await settle();
		expect(heading()).toBe('Terror');
		const back = vi
			.spyOn(TestBed.inject(Location), 'back')
			.mockReturnValue(undefined);

		page().querySelector<HTMLElement>('[aria-label="Voltar"]')?.click();

		expect(back).toHaveBeenCalled();
	});

	it('goes back to the library even when the collection was opened by its address', async () => {
		await open('/library?collection=terror');
		const back = vi
			.spyOn(TestBed.inject(Location), 'back')
			.mockReturnValue(undefined);

		page().querySelector<HTMLElement>('[aria-label="Voltar"]')?.click();
		await settle();

		expect(back).not.toHaveBeenCalled();
		expect(heading()).toBe('Minha biblioteca');
	});

	it('shows the library when the address has a collection that is gone', async () => {
		await open('/library?collection=gone');

		expect(heading()).toBe('Minha biblioteca');
	});

	it('takes the collection out only after the API deletes it', async () => {
		await open('/library');
		choose('Romance', 'Excluir');
		expect(names()).toContain('Romance');

		confirmDelete();
		await settle();
		expect(names()).toContain('Romance');

		http.expectOne('collections/romance').flush({});
		await settle();
		expect(names()).not.toContain('Romance');
	});

	it('keeps the collection that the API could not delete', async () => {
		await open('/library');
		choose('Romance', 'Excluir');
		confirmDelete();
		http.expectOne('collections/romance').flush(null, {
			status: 500,
			statusText: 'Error',
		});
		await settle();

		expect(names()).toContain('Romance');
		expect(page().querySelector('.deleting')).toBeNull();
	});

	it('leaves the open collection after deleting it', async () => {
		await open('/library?collection=terror');
		choose('Terror', 'Excluir');
		confirmDelete();
		http.expectOne('collections/terror').flush({});
		await settle();
		await settle();

		expect(TestBed.inject(Router).url).toBe('/library');
		expect(names()).toEqual(['Favoritos', 'Romance']);
	});

	describe('editing', () => {
		const data = { title: 'Drama', description: '', isPublic: true };
		const failure = { status: 500, statusText: 'Error' };

		function save() {
			choose('Romance', 'Editar');
			const dialog = notifications.modal()?.componentData as
				| {
						close: (
							data: CollectionEditData,
						) => Promise<string | null>;
				  }
				| undefined;
			return dialog?.close(data);
		}

		it('sends only what the API accepts and shows the new name', async () => {
			await open('/library');
			const saved = save();
			const request = http.expectOne('collections/romance');
			// An empty cover makes the API refuse the whole change.
			expect(request.request.body).toEqual(data);
			request.flush({ data: { message: 'ok' } });

			expect(await saved).toBeNull();
			await settle();
			expect(names()).toContain('Drama');
			expect(notifications.modal()).toBeNull();
		});

		it('keeps the dialog open with the reason when it fails', async () => {
			await open('/library');
			const saved = save();
			http.expectOne('collections/romance').flush(null, failure);

			expect(await saved).toContain('Tente novamente');
			expect(notifications.modal()).not.toBeNull();
			expect(names()).toContain('Romance');
		});

		it('still tells about the failure when the dialog was dismissed', async () => {
			await open('/library');
			const error = vi
				.spyOn(notifications, 'error')
				.mockReturnValue(undefined as never);
			const saved = save();
			notifications.dismissModal();
			http.expectOne('collections/romance').flush(null, failure);
			await saved;

			expect(error).toHaveBeenCalled();
		});
	});

	describe('sharing', () => {
		let copy: Mock;

		beforeEach(() => {
			copy = vi
				.spyOn(navigator.clipboard, 'writeText')
				.mockResolvedValue(undefined);
		});

		it('copies an address with the owner, which the API needs', async () => {
			await open('/library');
			choose('Terror', 'Compartilhar');

			expect(copy).toHaveBeenCalledWith(
				`${location.origin}/collection/terror?owner=me`,
			);
		});

		it('does not copy an address that nobody else could open', async () => {
			await open('/library');
			choose('Romance', 'Compartilhar');

			expect(copy).not.toHaveBeenCalled();
		});
	});
});
