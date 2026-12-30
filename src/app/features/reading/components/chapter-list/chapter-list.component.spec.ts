import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookService } from '@features/books/services/book.service';
import { DownloadService } from '@features/books/services/download.service';
import { ChapterCursorPage } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import { ChapterListComponent } from './chapter-list.component';

describe('ChapterListComponent', () => {
	let fixture: ComponentFixture<ChapterListComponent>;
	let getChapters: jasmine.Spy;
	let getDownloaded: jasmine.Spy;

	const page = (ids: number[], nextCursor: string | null) =>
		({
			data: ids.map((index) => ({
				id: `c${index}`,
				title: index === 2 ? '' : `Título ${index}`,
				index,
			})),
			nextCursor,
			hasNextPage: nextCursor !== null,
			availableLanguages: [],
		}) as unknown as ChapterCursorPage;

	const links = () =>
		Array.from<HTMLAnchorElement>(
			fixture.nativeElement.querySelectorAll('a.chapter'),
		);

	const render = async (inputs: Record<string, unknown> = {}) => {
		fixture = TestBed.createComponent(ChapterListComponent);
		for (const [name, value] of Object.entries({
			bookId: 'b1',
			currentChapterId: 'c3',
			position: '12 de 19',
			...inputs,
		})) {
			fixture.componentRef.setInput(name, value);
		}
		fixture.detectChanges();
		await fixture.whenStable();
		fixture.detectChanges();
	};

	beforeEach(() => {
		TestBed.configureTestingModule({
			imports: [ChapterListComponent, SharedTestingModule],
		});
		getChapters = spyOn(
			TestBed.inject(BookService),
			'getChapters',
		).and.returnValues(of(page([1, 2], 'next')), of(page([3], null)));
		getDownloaded = spyOn(
			TestBed.inject(DownloadService),
			'getChaptersByBook',
		).and.resolveTo([]);
	});

	it('should list every chapter of the language being read and link to it', async () => {
		await render({ languageCode: 'en' });

		expect(getChapters.calls.allArgs().map(([, o]) => o)).toEqual([
			jasmine.objectContaining({ languageCode: 'en', cursor: undefined }),
			jasmine.objectContaining({ languageCode: 'en', cursor: 'next' }),
		]);
		expect(links().map((a) => a.getAttribute('href'))).toEqual([
			'/books/b1/c1',
			'/books/b1/c2',
			'/books/b1/c3',
		]);
		expect(links()[1].textContent).toContain('Capítulo 2');
	});

	it('should mark only the open chapter, with the position in it', async () => {
		await render();
		const current = links().filter((a) => a.hasAttribute('aria-current'));
		expect(current.length).toBe(1);
		expect(current[0].textContent).toContain('Título 3');
		expect(current[0].textContent).toContain('12 de 19');
	});

	it('should fall back to the downloaded chapters, in reading order', async () => {
		getChapters.and.returnValue(throwError(() => new Error('offline')));
		getDownloaded.and.resolveTo([
			{ id: 'c9', title: 'Nove', index: 9 },
			{ id: 'c3', title: 'Três', index: 3 },
		]);
		await render();

		expect(links().map((a) => a.getAttribute('href'))).toEqual([
			'/books/b1/c3',
			'/books/b1/c9',
		]);
		expect(fixture.nativeElement.textContent).toContain('Sem conexão');
	});

	it('should offer to try again when there is nothing to show', async () => {
		getChapters.and.returnValue(throwError(() => new Error('down')));
		await render();
		getChapters.and.returnValue(of(page([3], null)));

		fixture.nativeElement.querySelector('.notice button').click();
		await fixture.whenStable();
		fixture.detectChanges();
		expect(links().length).toBe(1);
	});

	it('should keep the administration actions to administrators', async () => {
		await render({ hasOriginalLink: true });
		expect(fixture.nativeElement.querySelector('footer')).toBeNull();

		fixture.componentRef.setInput('admin', true);
		fixture.detectChanges();
		expect(
			fixture.nativeElement.querySelector('footer').textContent,
		).toContain('Link original');
	});
});
