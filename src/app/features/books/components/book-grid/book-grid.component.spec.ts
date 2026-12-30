import { TestBed } from '@angular/core/testing';
import { BookList } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { BookGridComponent } from './book-grid.component';

describe('BookGridComponent', () => {
	const books = (ids: string[]) =>
		ids.map((id) => ({
			id,
			title: `Livro ${id}`,
			cover: `http://covers.test/${id}.jpg`,
		})) as BookList[];

	const setup = (inputs: Record<string, unknown>) => {
		TestBed.configureTestingModule({
			imports: [BookGridComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(BookGridComponent);
		const update = (values: Record<string, unknown>) => {
			for (const [name, value] of Object.entries(values)) {
				fixture.componentRef.setInput(name, value);
			}
			fixture.detectChanges();
		};
		update(inputs);
		return { element: fixture.nativeElement as HTMLElement, update };
	};

	const loading = (element: HTMLElement) =>
		[...element.querySelectorAll('.cover-image')].map((image) =>
			image.getAttribute('fetchpriority') === 'high'
				? 'priority'
				: image.getAttribute('loading'),
		);

	it('has the books ready in the first render, for the server to send them', () => {
		const { element } = setup({ books: books(['a', 'b']) });

		expect(
			[...element.querySelectorAll('.title')].map((title) =>
				title.textContent?.trim(),
			),
		).toEqual(['Livro a', 'Livro b']);
	});

	it('prioritises one cover and leaves the ones after the first row for later', () => {
		const { element } = setup({ books: books(['a', 'b', 'c', 'd', 'e']) });

		expect(loading(element)).toEqual([
			'priority',
			'eager',
			'eager',
			'lazy',
			'lazy',
		]);
	});

	it('accepts the same books in another order', () => {
		const { element, update } = setup({
			books: books(['a', 'b', 'c', 'd']),
		});

		expect(() =>
			update({ books: books(['d', 'c', 'b', 'a']) }),
		).not.toThrow();
		expect(element.querySelector('.title')?.textContent?.trim()).toBe(
			'Livro d',
		);
	});

	it('shows placeholders only while there is nothing to show', () => {
		const { element, update } = setup({ books: [], isLoading: true });
		expect(element.querySelector('[role="status"]')).not.toBeNull();
		expect(element.querySelector('.skeleton')).not.toBeNull();

		update({ books: books(['a']) });
		expect(element.querySelector('.skeleton')).toBeNull();
		expect(element.querySelector('app-book-card')).not.toBeNull();
	});

	it('explains an empty result', () => {
		const { element } = setup({ books: [] });

		expect(element.textContent).toContain('Nenhum livro disponível.');
		expect(element.textContent).toContain(
			'Tente outra busca ou limpe os filtros.',
		);
	});
});
