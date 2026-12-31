import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthorsService } from '@features/books/services/authors.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { BookBasic, BookDetail, TypeBook } from '@models/book.models';
import { of } from 'rxjs';
import type { Mock } from 'vitest';
import { BookEditModalComponent } from './book-edit-modal.component';

describe('BookEditModalComponent', () => {
	let component: BookEditModalComponent;
	let fixture: ComponentFixture<BookEditModalComponent>;
	let close: Mock;
	const book = {
		id: 'b1',
		title: 'Lâmina Rubra',
		publication: 2021,
		type: TypeBook.MANGA,
		originalLanguageCode: 'ja-JP',
		tags: [],
		authors: [],
		sensitiveContent: [],
		localizedDescriptions: [
			{ description: 'Antes', languageCode: 'pt-BR' },
		],
		searchTerms: ['kurenai'],
		originalUrl: ['https://a.com/x'],
	} as unknown as BookBasic & BookDetail;

	const tabs = () =>
		Array.from<HTMLButtonElement>(
			fixture.nativeElement.querySelectorAll('[role=tab]'),
		);

	beforeEach(async () => {
		const empty = of([]);
		await TestBed.configureTestingModule({
			imports: [BookEditModalComponent],
			providers: [
				{ provide: TagsService, useValue: { getAllTags: () => empty } },
				{ provide: AuthorsService, useValue: { getAll: () => empty } },
				{
					provide: SensitiveContentService,
					useValue: { getSensitiveContent: () => empty },
				},
			],
		}).compileComponents();

		close = vi.fn().mockName('close').mockResolvedValue(undefined);
		fixture = TestBed.createComponent(BookEditModalComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('book', book);
		fixture.componentRef.setInput('close', close);
		document.body.appendChild(fixture.nativeElement);
		fixture.detectChanges();
	});

	afterEach(() => fixture.nativeElement.remove());

	it('saves a synopsis edited in place, and leaves the book as it was', async () => {
		component.updateLocalizedDescriptionText(0, 'Depois');

		await component.onSave();

		expect(close).toHaveBeenCalledTimes(1);

		expect(close).toHaveBeenCalledWith({
			id: 'b1',
			data: {
				description: 'Depois',
				localizedDescriptions: [
					{ description: 'Depois', languageCode: 'pt-BR', rank: 0 },
				],
			},
		});
		expect(book.localizedDescriptions?.[0].description).toBe('Antes');
	});

	it('sends the year as a number, the only thing the API takes', async () => {
		component.editForm.controls['publication'].setValue('2022');

		await component.onSave();

		expect(close).toHaveBeenCalledTimes(1);

		expect(close).toHaveBeenCalledWith({
			id: 'b1',
			data: { publication: 2022 },
		});
	});

	it('goes to the tab of the invalid field instead of saving', async () => {
		component.editForm.controls['title'].setValue('');
		component.activeTab.set('Links');

		await component.onSave();

		expect(close).not.toHaveBeenCalled();
		expect(component.activeTab()).toBe('Básico');
	});

	it('walks through the tabs with the arrows, and wraps around', () => {
		tabs()[0].focus();
		tabs()[0].dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
		);
		fixture.detectChanges();

		expect(component.activeTab()).toBe('Links');
		expect(document.activeElement).toBe(tabs()[3]);
	});
});
