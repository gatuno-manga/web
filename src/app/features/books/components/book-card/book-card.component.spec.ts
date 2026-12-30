import { TestBed } from '@angular/core/testing';
import { DownloadService } from '@features/books/services/download.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { BookCardComponent, BookCardData } from './book-card.component';

describe('BookCardComponent', () => {
	const book: BookCardData = {
		id: 'b1',
		title: 'Lâmina Rubra',
		description: 'Uma sinopse',
		cover: 'http://covers.test/b1.jpg',
		originalLanguageCode: 'ja-JP',
	};

	const render = (
		data: Partial<BookCardData> = {},
		inputs: Record<string, unknown> = {},
	) => {
		TestBed.configureTestingModule({
			imports: [BookCardComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(BookCardComponent);
		fixture.componentRef.setInput('book', { ...book, ...data });
		for (const [name, value] of Object.entries(inputs)) {
			fixture.componentRef.setInput(name, value);
		}
		fixture.detectChanges();
		return fixture.nativeElement as HTMLElement;
	};

	it('links to the book by its title', () => {
		const link = render().querySelector('a');

		expect(link?.getAttribute('href')).toBe('/books/b1');
		expect(link?.textContent).toBe('Lâmina Rubra');
	});

	it('describes the cover and the country of origin', () => {
		const element = render();

		expect(element.querySelector('.cover-image')?.getAttribute('alt')).toBe(
			'Capa de Lâmina Rubra',
		);
		expect(element.querySelector('.flag')?.getAttribute('alt')).toBe(
			'Origem: Japão',
		);
	});

	it('shows no flag when the origin is missing or not known', () => {
		expect(
			render({ originalLanguageCode: null }).querySelector('.flag'),
		).toBeNull();
		TestBed.resetTestingModule();
		expect(
			render({ originalLanguageCode: 'xx' }).querySelector('.flag'),
		).toBeNull();
	});

	it('shows a placeholder for a book without a cover', () => {
		const element = render({ cover: null });

		expect(element.querySelector('.cover-image')).toBeNull();
		expect(element.querySelector('img')?.getAttribute('alt')).toBe(
			'Sem capa',
		);
	});

	it('downloads the cover only when it gets near the screen by default', () => {
		expect(
			render().querySelector('.cover-image')?.getAttribute('loading'),
		).toBe('lazy');
	});

	it('shows the progress bar only for a book being read, even at zero', () => {
		const hidden = (element: HTMLElement) =>
			element.querySelector('.progress--hidden') !== null;

		expect(hidden(render())).toBeTrue();
		TestBed.resetTestingModule();
		expect(hidden(render({}, { progress: 0 }))).toBeFalse();
		TestBed.resetTestingModule();
		const element = render({}, { progress: 0.25 });
		expect(
			element.querySelector<HTMLElement>('.progress span')?.style.width,
		).toBe('25%');
	});

	it('opens the menu of its book on right click', async () => {
		const element = render();
		spyOn(
			TestBed.inject(DownloadService),
			'isBookDownloaded',
		).and.resolveTo(false);
		const click = new MouseEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
		});

		element.querySelector('a')?.dispatchEvent(click);
		await Promise.resolve();

		expect(click.defaultPrevented).toBeTrue();
		expect(TestBed.inject(ContextMenuService).state().visible).toBeTrue();
	});
});
