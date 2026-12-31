import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createEpub } from '@testing/epub';
import { TextProgressEvent } from '../text-reader/text-reader.component';
import { EpubReaderComponent } from './epub-reader.component';

describe('EpubReaderComponent', () => {
	let component: EpubReaderComponent;
	let fixture: ComponentFixture<EpubReaderComponent>;
	let element: HTMLElement;
	let progress: TextProgressEvent[];

	const open = async (data: Uint8Array<ArrayBuffer> = createEpub()) => {
		const url = URL.createObjectURL(new Blob([data]));
		fixture.componentRef.setInput('src', url);
		fixture.detectChanges();
		for (
			let i = 0;
			i < 100 &&
			!element.querySelector('app-text-reader, [role="alert"]');
			i++
		) {
			await new Promise((resolve) => setTimeout(resolve, 10));
			fixture.detectChanges();
		}
		URL.revokeObjectURL(url);
	};
	const heading = () => element.querySelector('h1')?.textContent?.trim();
	const nextButton = () =>
		element.querySelector<HTMLButtonElement>('button.next');

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [EpubReaderComponent],
		}).compileComponents();
		fixture = TestBed.createComponent(EpubReaderComponent);
		component = fixture.componentInstance;
		element = fixture.nativeElement;
		document.body.append(element);
		progress = [];
		component.progressChange.subscribe((event) => progress.push(event));
	});

	it('opens at the first section and names the next one', async () => {
		await open();

		expect(heading()).toBe('Prólogo');
		expect(nextButton()?.textContent?.trim()).toBe(
			'Próximo trecho: 1. A carta',
		);
		expect(component.isFirstSection()).toBeTrue();
	});

	it('goes through the sections until the last one, where the next chapter takes over', async () => {
		await open();

		nextButton()?.click();
		fixture.detectChanges();
		expect(heading()).toBe('1. A carta');

		expect(component.next()).toBeTrue();
		fixture.detectChanges();
		expect(heading()).toBe('3. Sal e ferrugem');
		expect(element.querySelector('.part')?.textContent).toBe('Parte II');
		expect(component.isLastSection()).toBeTrue();
		expect(nextButton()).toBeNull();
		expect(component.next()).toBeFalse();
		expect(heading()).toBe('3. Sal e ferrugem');
	});

	it('marks the chapter of a part that has no page of its own, not the part', async () => {
		await open();
		component.scrollToPage(5);

		expect(component.currentEntry()?.title).toBe('3. Sal e ferrugem');
	});

	it('marks the entry that was chosen, even when it shares the section', async () => {
		await open();
		const part = component.toc()[2];
		component.openEntry(part);

		expect(component.currentEntry()).toBe(part);
	});

	it('counts the pages from the start of the book, so that the place can be saved', async () => {
		await open();
		component.next();

		expect(progress.at(-1)).toEqual({
			pageIndex: 1,
			totalPages: 6,
			scrollPercentage: (1 / 6) * 100,
		});
	});

	it('returns to the section of a saved page', async () => {
		await open();
		component.scrollToPage(4);
		fixture.detectChanges();
		expect(heading()).toBe('1. A carta');

		component.scrollToPercentage(100);
		fixture.detectChanges();
		expect(heading()).toBe('3. Sal e ferrugem');
	});

	it('follows links inside the book', async () => {
		await open();
		component.scrollToPage(5);
		fixture.detectChanges();
		element.querySelector<HTMLElement>('a[href^="#"]')?.click();
		fixture.detectChanges();

		expect(heading()).toBe('1. A carta');
	});

	it('never runs code that comes in the book', async () => {
		await open();
		component.scrollToPage(5);
		fixture.detectChanges();

		const content = element.querySelector('.html-content');
		expect(content?.textContent).toContain('O barco rangia.');
		expect(content?.querySelector('script, [onclick], [style]')).toBeNull();
	});

	it('frees the pictures of a section when leaving it', async () => {
		const revoke = spyOn(URL, 'revokeObjectURL').and.callThrough();
		await open();
		component.scrollToPage(5);
		fixture.detectChanges();
		const picture = element.querySelector('img')?.src as string;
		expect(picture).toMatch(/^blob:/);
		expect(revoke).not.toHaveBeenCalledWith(picture);

		component.previous();
		expect(revoke).toHaveBeenCalledWith(picture);
	});

	it('offers the file and the end of the chapter when the book does not open', async () => {
		spyOn(console, 'error');
		await open(new Uint8Array([1, 2, 3]));

		expect(element.querySelector('[role="alert"] a')).not.toBeNull();
		expect(component.isLastSection()).toBeTrue();
		expect(component.next()).toBeFalse();
	});
});
