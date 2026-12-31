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

	it('prioritises the main cover of the page', () => {
		const cover = render({}, { coverLoading: 'priority' }).querySelector(
			'.cover-image',
		);

		expect(cover?.getAttribute('fetchpriority')).toBe('high');
		expect(cover?.getAttribute('loading')).toBe('eager');
	});

	it('shows the cover of a downloaded book, which is an object or data URL', () => {
		const objectUrl = URL.createObjectURL(new Blob());
		for (const cover of [
			objectUrl,
			'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
		]) {
			expect(
				render({ cover })
					.querySelector('.cover-image')
					?.getAttribute('src'),
			).toBe(cover);
			TestBed.resetTestingModule();
		}
		URL.revokeObjectURL(objectUrl);
	});

	it('puts the synopsis over the cover, except in the list layout', () => {
		expect(
			render({}, { layout: 'cover' }).querySelector('.cover .synopsis')
				?.textContent,
		).toBe('Uma sinopse');
		TestBed.resetTestingModule();
		const element = render({}, { layout: 'list' });
		expect(element.querySelector('.synopsis')).toBeNull();
		expect(element.querySelector('.texts .summary')?.textContent).toBe(
			'Uma sinopse',
		);
	});

	const coverVariants = [600, 300, 150, 75].map((width) => ({
		width,
		url: `http://covers.test/b1_w${width}.jpg`,
	}));

	it('downloads a cover as small as the list layout shows it on each screen', () => {
		const cover = render(
			{ coverVariants },
			{ layout: 'list' },
		).querySelector('.cover-image');

		expect(cover?.getAttribute('srcset')).toBe(
			'http://covers.test/b1_w75.jpg 1x, http://covers.test/b1_w150.jpg 2x, http://covers.test/b1_w300.jpg 3x',
		);
	});

	it('keeps the regular cover in the list layout until it has other sizes', () => {
		const cover = render({}, { layout: 'list' }).querySelector(
			'.cover-image',
		);

		expect(cover?.getAttribute('srcset')).not.toContain('_w');
		expect(cover?.getAttribute('src')).toBe(book.cover);
	});

	it('keeps the regular cover in the layouts that show it large', () => {
		const cover = render({ coverVariants }).querySelector('.cover-image');

		expect(cover?.getAttribute('src')).toBe(book.cover);
		expect(cover?.hasAttribute('srcset')).toBe(false);
	});

	it('changes the size of the cover along with the layout', () => {
		TestBed.configureTestingModule({
			imports: [BookCardComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(BookCardComponent);
		fixture.componentRef.setInput('book', { ...book, coverVariants });
		fixture.detectChanges();

		fixture.componentRef.setInput('layout', 'list');
		fixture.detectChanges();

		const cover = fixture.nativeElement.querySelector('.cover-image');
		expect(cover.getAttribute('srcset')).toContain('b1_w75.jpg 1x');
	});

	it('glows with the colour of the cover only when it is known', () => {
		expect(render({ dominantColor: '#445566' }).classList).toContain(
			'has-cover-color',
		);
		TestBed.resetTestingModule();
		expect(render().classList).not.toContain('has-cover-color');
	});

	it('tells that the book is downloaded only where it is asked to', async () => {
		const downloaded = async (inputs: Record<string, unknown>) => {
			TestBed.configureTestingModule({
				imports: [BookCardComponent, SharedTestingModule],
			});
			vi.spyOn(
				TestBed.inject(DownloadService),
				'isBookDownloaded',
			).mockResolvedValue(true);
			const fixture = TestBed.createComponent(BookCardComponent);
			fixture.componentRef.setInput('book', book);
			for (const [name, value] of Object.entries(inputs)) {
				fixture.componentRef.setInput(name, value);
			}
			fixture.detectChanges();
			await fixture.whenStable();
			fixture.detectChanges();
			return fixture.nativeElement.querySelector(
				'[aria-label="Baixado"]',
			);
		};

		expect(await downloaded({ downloadStatus: true })).not.toBeNull();
		TestBed.resetTestingModule();
		expect(await downloaded({})).toBeNull();
	});

	it('shows the progress bar only for a book being read, even at zero', () => {
		const hidden = (element: HTMLElement) =>
			element.querySelector('.progress--hidden') !== null;

		expect(hidden(render())).toBe(true);
		TestBed.resetTestingModule();
		expect(hidden(render({}, { progress: 0 }))).toBe(false);
		TestBed.resetTestingModule();
		const element = render({}, { progress: 0.25 });
		expect(
			element.querySelector<HTMLElement>('.progress span')?.style.width,
		).toBe('25%');
	});

	it('opens the menu of its book on right click', async () => {
		const element = render();
		vi.spyOn(
			TestBed.inject(DownloadService),
			'hasSavedChapters',
		).mockResolvedValue(false);
		const click = new MouseEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
		});

		element.querySelector('a')?.dispatchEvent(click);
		await Promise.resolve();

		expect(click.defaultPrevented).toBe(true);
		expect(TestBed.inject(ContextMenuService).state().visible).toBe(true);
	});
});
