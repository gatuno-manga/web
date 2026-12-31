import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of } from 'rxjs';
import { CollectionComponent } from './collection.component';

const ID = '550e8400-e29b-41d4-a716-446655440000';
const OWNER = '0190a6f2-7c1b-7d3e-8f00-1234567890ab';
const COLLECTIONS = `users/${OWNER}/public/collections`;

describe('CollectionComponent', () => {
	let fixture: ComponentFixture<CollectionComponent>;
	let http: HttpTestingController;

	const page = () => fixture.nativeElement as HTMLElement;

	function open(id: string, owner?: string) {
		TestBed.configureTestingModule({
			imports: [CollectionComponent, SharedTestingModule],
			providers: [
				provideHttpClientTesting(),
				{
					provide: ActivatedRoute,
					useValue: {
						paramMap: of(convertToParamMap({ id })),
						queryParamMap: of(
							convertToParamMap(owner ? { owner } : {}),
						),
					},
				},
			],
		});
		http = TestBed.inject(HttpTestingController);
		fixture = TestBed.createComponent(CollectionComponent);
		fixture.detectChanges();
	}

	function answerWithCollection() {
		http.expectOne(COLLECTIONS).flush({
			data: [
				{
					id: ID,
					title: 'Romance',
					description: null,
					coverUrl: null,
					books: ['book'],
				},
			],
		});
		http.expectOne(`users/${OWNER}/public/profile`).flush({
			data: { userName: 'luna' },
		});
		http.expectOne((request) => request.url === 'books').flush({
			data: [{ id: 'book', title: 'Um livro', cover: '/cover.webp' }],
		});
		fixture.detectChanges();
	}

	for (const [id, owner] of [
		[ID, '../../x'],
		[ID, `${OWNER}/../../x`],
		['../..', OWNER],
		[ID, undefined],
	]) {
		it(`asks nothing from the API for ${id} of ${owner}`, () => {
			open(id as string, owner);

			http.expectNone(() => true);
			expect(page().querySelector('h1')?.textContent).toBe(
				'Coleção não encontrada',
			);
		});
	}

	it('shows the books of the collection and whose it is', () => {
		open(ID, OWNER);
		answerWithCollection();

		expect(page().querySelector('h1')?.textContent).toBe('Romance');
		expect(page().querySelector('.meta')?.textContent).toBe(
			'1 livro · coleção de luna',
		);
		expect(page().querySelectorAll('app-book-card').length).toBe(1);
		expect(TestBed.inject(Title).getTitle()).toContain('Romance');
	});

	it('does not tell a private collection from a deleted one', () => {
		open(ID, OWNER);
		http.expectOne(COLLECTIONS).flush({ data: [] });
		fixture.detectChanges();

		expect(page().textContent).toContain(
			'Ela pode ser privada ou ter sido apagada.',
		);
	});

	it('tries again after a failure, which is not a missing collection', () => {
		open(ID, OWNER);
		http.expectOne(COLLECTIONS).flush(null, {
			status: 500,
			statusText: 'Error',
		});
		fixture.detectChanges();
		expect(page().textContent).not.toContain('Coleção não encontrada');

		page().querySelector<HTMLElement>('app-button')?.click();
		answerWithCollection();

		expect(page().querySelector('h1')?.textContent).toBe('Romance');
	});

	it('goes back to the owner when it was opened from a shared link', () => {
		open(ID, OWNER);
		answerWithCollection();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockReturnValue(undefined as never);

		page().querySelector<HTMLElement>('[aria-label="Voltar"]')?.click();

		expect(navigate).toHaveBeenCalledWith(['/users', OWNER]);
	});
});
