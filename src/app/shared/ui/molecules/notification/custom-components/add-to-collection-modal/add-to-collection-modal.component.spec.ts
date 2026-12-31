import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CollectionService } from '@features/books/services/collection.service';
import { Collection, LibraryCollection } from '@models/collection.models';
import { of, Subject, throwError } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { AddToCollectionModalComponent } from './add-to-collection-modal.component';

const collection = (
	id: string,
	data: Partial<LibraryCollection> = {},
): LibraryCollection => ({
	id,
	title: id,
	isPublic: false,
	bookIds: [],
	covers: [],
	...data,
});

describe('AddToCollectionModalComponent', () => {
	let component: AddToCollectionModalComponent;
	let fixture: ComponentFixture<AddToCollectionModalComponent>;
	let service: MockedObject<CollectionService>;
	let close: Mock;

	const element = () => fixture.nativeElement as HTMLElement;
	const rows = () =>
		Array.from(
			element().querySelectorAll<HTMLButtonElement>('.collection'),
		);
	const text = (row: HTMLElement) =>
		Array.from(
			row.querySelectorAll('.name, .count, .status-label'),
			(part) => part.textContent,
		).join(' ');
	const click = (row: HTMLElement) => {
		row.click();
		fixture.detectChanges();
	};

	beforeEach(async () => {
		service = {
			getLibrary: vi.fn().mockName('CollectionService.getLibrary'),
			createCollection: vi
				.fn()
				.mockName('CollectionService.createCollection'),
			addBookToCollection: vi
				.fn()
				.mockName('CollectionService.addBookToCollection'),
		} as unknown as MockedObject<CollectionService>;
		service.getLibrary.mockReturnValue(
			of([
				collection('favorites', { isFavorites: true }),
				collection('Para ler', { bookIds: ['x'] }),
				collection('Lidos', { bookIds: ['x', 'book'] }),
			]),
		);
		await TestBed.configureTestingModule({
			imports: [AddToCollectionModalComponent],
			providers: [{ provide: CollectionService, useValue: service }],
		}).compileComponents();

		close = vi.fn().mockName('close');
		fixture = TestBed.createComponent(AddToCollectionModalComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('bookId', 'book');
		fixture.componentRef.setInput('bookTitle', 'Test Book');
		fixture.componentRef.setInput('close', close);
		document.body.appendChild(fixture.nativeElement);
		fixture.detectChanges();
	});

	afterEach(() => fixture.nativeElement.remove());

	it('leaves out the favorites, which are not a collection the API can add to', () => {
		expect(rows().map(text)).toEqual([
			'Para ler 1 livro',
			'Lidos 2 livros Já está aqui',
		]);
	});

	it('does not send again a book that is there or on its way', () => {
		const answer = new Subject<void>();
		service.addBookToCollection.mockReturnValue(answer);

		click(rows()[1]);
		expect(service.addBookToCollection).not.toHaveBeenCalled();

		click(rows()[0]);
		click(rows()[0]);
		expect(service.addBookToCollection).toHaveBeenCalledTimes(1);
		expect(service.addBookToCollection).toHaveBeenCalledWith('Para ler', {
			bookId: 'book',
		});
	});

	it('stays open after adding, so the book can go to more than one collection', () => {
		service.addBookToCollection.mockReturnValue(of(undefined));

		click(rows()[0]);

		expect(text(rows()[0])).toBe('Para ler 2 livros Já está aqui');
		expect(close).not.toHaveBeenCalled();
	});

	it('says when the book was not added, and lets the user try again', () => {
		service.addBookToCollection.mockReturnValue(
			throwError(() => new Error('offline')),
		);

		click(rows()[0]);

		expect(element().querySelector('[role=alert]')?.textContent).toContain(
			'Para ler',
		);
		expect(rows()[0].hasAttribute('aria-disabled')).toBe(false);
	});

	it('puts the book in the collection it creates', () => {
		service.createCollection.mockReturnValue(
			of({ id: 'new', title: 'Vinganças' } as Collection),
		);
		service.addBookToCollection.mockReturnValue(of(undefined));

		component.startCreating();
		fixture.detectChanges();
		component.newCollectionTitle.set(' Vinganças ');
		component.createCollection();
		fixture.detectChanges();

		expect(service.addBookToCollection).toHaveBeenCalledTimes(1);

		expect(service.addBookToCollection).toHaveBeenCalledWith('new', {
			bookId: 'book',
		});
		expect(text(rows()[0])).toBe('Vinganças 1 livro Já está aqui');
	});

	it('leaves the new collection on the first Escape and the dialog on the next', () => {
		const pressEscape = () => {
			element()
				.querySelector('.dialog')
				?.dispatchEvent(
					new KeyboardEvent('keydown', { key: 'Escape' }),
				);
			fixture.detectChanges();
		};
		component.startCreating();
		fixture.detectChanges();

		pressEscape();
		expect(component.isCreating()).toBe(false);
		expect(close).not.toHaveBeenCalled();

		pressEscape();
		expect(close).toHaveBeenCalled();
	});
});
