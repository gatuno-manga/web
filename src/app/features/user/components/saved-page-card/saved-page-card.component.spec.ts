import { TestBed } from '@angular/core/testing';
import { PublicUserSavedPage } from '@models/public-user.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { SavedPageCardComponent } from './saved-page-card.component';

const SAVED: PublicUserSavedPage = {
	id: 's1',
	page: { index: 12, path: '/p12.webp' },
	chapter: { id: 'c118', index: '118.00000' },
	book: { id: 'b1', title: 'Lâmina Rubra' },
	comment: 'O silêncio antes do golpe diz tudo.',
	createdAt: '',
};

describe('SavedPageCardComponent', () => {
	const render = (data: Partial<PublicUserSavedPage> = {}) => {
		TestBed.configureTestingModule({ imports: [SharedTestingModule] });
		const fixture = TestBed.createComponent(SavedPageCardComponent);
		fixture.componentRef.setInput('savedPage', { ...SAVED, ...data });
		fixture.detectChanges();
		return fixture.nativeElement as HTMLElement;
	};

	it('opens the chapter and tells where the page is', () => {
		const card = render();

		expect(card.querySelector('a')?.getAttribute('href')).toBe(
			'/books/b1/c118',
		);
		// The API sends the decimal column of the chapter as text.
		expect(card.querySelector('.position')?.textContent).toBe(
			'Cap. 118 · Pág. 12',
		);
	});

	it('does not lead to a book that was deleted', () => {
		const card = render({ book: null });

		expect(card.querySelector('a')).toBeNull();
		expect(card.querySelector('.title')?.textContent?.trim()).toBe(
			'Livro indisponível',
		);
	});
});
