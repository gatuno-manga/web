import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CollectionService } from '@features/books/services/collection.service';
import { Collection, LibraryCollection } from '@models/collection.models';
import { of, Subject, throwError } from 'rxjs';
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
	let service: jasmine.SpyObj<CollectionService>;
	let close: jasmine.Spy;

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
		service = jasmine.createSpyObj('CollectionService', [
			'getLibrary',
			'createCollection',
			'addBookToCollection',
		]);
		service.getLibrary.and.returnValue(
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

		close = jasmine.createSpy('close');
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
		service.addBookToCollection.and.returnValue(answer);

		click(rows()[1]);
		expect(service.addBookToCollection).not.toHaveBeenCalled();

		click(rows()[0]);
		click(rows()[0]);
		expect(service.addBookToCollection).toHaveBeenCalledOnceWith(
			'Para ler',
			{ bookId: 'book' },
		);
	});

	it('stays open after adding, so the book can go to more than one collection', () => {
		service.addBookToCollection.and.returnValue(of(undefined));

		click(rows()[0]);

		expect(text(rows()[0])).toBe('Para ler 2 livros Já está aqui');
		expect(close).not.toHaveBeenCalled();
	});

	it('says when the book was not added, and lets the user try again', () => {
		service.addBookToCollection.and.returnValue(
			throwError(() => new Error('offline')),
		);

		click(rows()[0]);

		expect(element().querySelector('[role=alert]')?.textContent).toContain(
			'Para ler',
		);
		expect(rows()[0].hasAttribute('aria-disabled')).toBeFalse();
	});

	it('puts the book in the collection it creates', () => {
		service.createCollection.and.returnValue(
			of({ id: 'new', title: 'Vinganças' } as Collection),
		);
		service.addBookToCollection.and.returnValue(of(undefined));

		component.startCreating();
		fixture.detectChanges();
		component.newCollectionTitle.set(' Vinganças ');
		component.createCollection();
		fixture.detectChanges();

		expect(service.addBookToCollection).toHaveBeenCalledOnceWith('new', {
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
		expect(component.isCreating()).toBeFalse();
		expect(close).not.toHaveBeenCalled();

		pressEscape();
		expect(close).toHaveBeenCalled();
	});
});
