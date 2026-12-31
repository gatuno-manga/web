import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookInteractionService } from '@features/books/services/book-interaction.service';
import { CollectionService } from '@features/books/services/collection.service';
import { of } from 'rxjs';
import { LibraryComponent } from './library.component';

describe('LibraryComponent', () => {
	let component: LibraryComponent;
	let fixture: ComponentFixture<LibraryComponent>;

	const mockCollectionService = {
		getMyCollections: jasmine
			.createSpy('getMyCollections')
			.and.returnValue(of([])),
	};

	const mockBookInteractionService = {
		getFavorites: jasmine
			.createSpy('getFavorites')
			.and.returnValue(of({ data: [] })),
	};

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [LibraryComponent],
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				{ provide: CollectionService, useValue: mockCollectionService },
				{
					provide: BookInteractionService,
					useValue: mockBookInteractionService,
				},
			],
		}).compileComponents();

		fixture = TestBed.createComponent(LibraryComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('shows the thumbnails of favorites and collections', () => {
		const http = TestBed.inject(HttpTestingController).expectOne('graphql');
		http.flush({
			data: {
				myFavorites: {
					data: [
						{
							book: {
								id: 'a',
								title: 'A',
								covers: [
									{
										thumbnailUrl: '/favorite_w300.webp',
										isMain: true,
									},
								],
							},
						},
					],
				},
				myCollections: {
					data: [
						{
							id: 'c',
							title: 'C',
							books: ['b'],
							bookCovers: [
								[
									{
										thumbnailUrl: '/collection_w300.webp',
										isMain: true,
									},
								],
							],
						},
					],
				},
			},
		});
		fixture.detectChanges();

		const images: HTMLImageElement[] = Array.from(
			fixture.nativeElement.querySelectorAll('.collage-item img'),
		);
		expect(images.map((image) => image.getAttribute('src'))).toEqual([
			'/favorite_w300.webp',
			'/collection_w300.webp',
		]);
		expect(component.collections()[0].books[0]).toEqual(
			jasmine.objectContaining({ cover: '/favorite_w300.webp' }),
		);
	});
});
