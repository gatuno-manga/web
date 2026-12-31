import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { BookService } from '@features/books/services/book.service';
import { BookList } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject } from 'rxjs';
import type { MockedObject } from 'vitest';
import { SearchMoleculeComponent } from './search.molecule';

describe('SearchMoleculeComponent', () => {
	let component: SearchMoleculeComponent;
	let fixture: ComponentFixture<SearchMoleculeComponent>;
	let mockBookService: MockedObject<BookService>;
	let mockRouter: MockedObject<Router>;
	let mockRoute: any;

	beforeEach(async () => {
		mockBookService = {
			getBooks: vi.fn().mockName('BookService.getBooks'),
		} as unknown as MockedObject<BookService>;
		mockRouter = {
			navigate: vi.fn().mockName('Router.navigate'),
		} as unknown as MockedObject<Router>;
		mockRoute = {
			snapshot: { queryParams: { type: 'manga' } },
		};

		await TestBed.configureTestingModule({
			imports: [SearchMoleculeComponent, SharedTestingModule],
			providers: [
				{ provide: BookService, useValue: mockBookService },
				{ provide: Router, useValue: mockRouter },
				{ provide: ActivatedRoute, useValue: mockRoute },
			],
		}).compileComponents();

		fixture = TestBed.createComponent(SearchMoleculeComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	describe('no mobile', () => {
		let host: HTMLElement;
		let openButton: HTMLButtonElement;
		let input: HTMLInputElement;

		beforeEach(() => {
			host = fixture.nativeElement;
			document.body.appendChild(host);
			openButton = host.querySelector(
				'.search-open button',
			) as HTMLButtonElement;
			input = host.querySelector('.search-input') as HTMLInputElement;
			// Os testes rodam em uma janela larga, onde o CSS esconde o botão.
			(host.querySelector('.search-open') as HTMLElement).style.cssText =
				'display: block; visibility: visible';
		});

		it('should open the field and move focus to it', () => {
			openButton.click();
			fixture.detectChanges();

			expect(openButton.getAttribute('aria-expanded')).toBe('true');
			expect(document.activeElement).toBe(input);
		});

		it('should close with Escape and return focus to the open button', () => {
			openButton.click();
			input.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
			);
			fixture.detectChanges();

			expect(openButton.getAttribute('aria-expanded')).toBe('false');
			expect(document.activeElement).toBe(openButton);
		});

		it('should close with the close button', () => {
			openButton.click();
			(
				host.querySelector('.search-close button') as HTMLButtonElement
			).click();

			expect(component.isSearchExpanded()).toBe(false);
		});

		it('should collapse without losing the term when focus leaves', () => {
			openButton.click();
			component.searchControl.setValue('lam');
			input.dispatchEvent(
				new FocusEvent('focusout', {
					bubbles: true,
					relatedTarget: document.body,
				}),
			);

			expect(component.isSearchExpanded()).toBe(false);
			expect(component.searchControl.value).toBe('lam');
		});

		it('should stay open while focus moves inside the search', () => {
			openButton.click();
			input.dispatchEvent(
				new FocusEvent('focusout', {
					bubbles: true,
					relatedTarget: host.querySelector('.search-submit button'),
				}),
			);

			expect(component.isSearchExpanded()).toBe(true);
		});
	});

	it('should search the typed term from the submit button, keeping active filters', () => {
		component.searchControl.setValue('lam');
		fixture.nativeElement.querySelector('.search-submit button').click();

		expect(mockRouter.navigate).toHaveBeenCalledWith(['/books'], {
			queryParams: { type: 'manga', search: 'lam', page: 1 },
		});
	});

	it('should not navigate from the submit button without a term', () => {
		fixture.nativeElement.querySelector('.search-submit button').click();

		expect(mockRouter.navigate).not.toHaveBeenCalled();
	});

	it('should download covers as small as the results show them on each screen', () => {
		component.isSearchExpanded.set(true);
		component.searchResults.set([
			{
				id: '1',
				title: 'Lâmina Rubra',
				cover: 'http://covers.test/b1_w300.jpg',
				coverVariants: [300, 150, 75].map((width) => ({
					width,
					url: `http://covers.test/b1_w${width}.jpg`,
				})),
			} as BookList,
		]);
		fixture.detectChanges();

		expect(
			fixture.nativeElement
				.querySelector('.book-mini-cover')
				.getAttribute('srcset'),
		).toBe(
			'http://covers.test/b1_w75.jpg 1x, http://covers.test/b1_w75.jpg 2x, http://covers.test/b1_w150.jpg 3x',
		);
	});

	it('should clear search', () => {
		component.isSearchExpanded.set(true);
		component.searchControl.setValue('test');
		component.searchResults.set([{ id: '1', title: 'Test Book' } as any]);
		component.focusedIndex.set(0);

		component.clearSearch();

		expect(component.isSearchExpanded()).toBe(false);
		expect(component.searchControl.value).toBe('');
		expect(component.searchResults().length).toBe(0);
		expect(component.focusedIndex()).toBe(-1);
	});

	it('should fetch books on search input', async () => {
		vi.useFakeTimers();
		mockBookService.getBooks.mockReturnValue(
			of({ data: [{ id: '1', title: 'Test Book' } as any] } as any),
		);

		component.searchControl.setValue('test');
		await vi.advanceTimersByTimeAsync(300); // debounce time

		expect(mockBookService.getBooks).toHaveBeenCalledWith({
			search: 'test',
			limit: 5,
		});
		expect(component.searchResults().length).toBe(1);
		expect(component.searchResults()[0].id).toBe('1');
	});

	it('should ignore a response that arrives after the field was cleared', async () => {
		vi.useFakeTimers();
		const response = new Subject<any>();
		mockBookService.getBooks.mockReturnValue(response);

		component.searchControl.setValue('test');
		await vi.advanceTimersByTimeAsync(300);
		expect(component.isSearching()).toBe(true);

		component.searchControl.setValue('');
		response.next({ data: [{ id: '1', title: 'Test Book' }] });

		expect(component.searchResults()).toEqual([]);
		expect(component.isSearching()).toBe(false);
	});

	it('should wait for a pause in typing before searching', async () => {
		vi.useFakeTimers();
		mockBookService.getBooks.mockReturnValue(of({ data: [] } as any));

		component.searchControl.setValue('te');
		await vi.advanceTimersByTimeAsync(200);
		component.searchControl.setValue('test');
		await vi.advanceTimersByTimeAsync(300);

		expect(mockBookService.getBooks).toHaveBeenCalledTimes(1);

		expect(mockBookService.getBooks).toHaveBeenCalledWith({
			search: 'test',
			limit: 5,
		});
	});
});
