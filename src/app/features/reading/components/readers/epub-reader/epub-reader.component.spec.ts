import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SettingsService } from '@features/user/services/settings.service';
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
		expect(component.isFirstSection()).toBe(true);
	});

	it('goes through the sections until the last one, where the next chapter takes over', async () => {
		await open();

		nextButton()?.click();
		fixture.detectChanges();
		expect(heading()).toBe('1. A carta');

		expect(component.next()).toBe(true);
		fixture.detectChanges();
		expect(heading()).toBe('3. Sal e ferrugem');
		expect(element.querySelector('.part')?.textContent).toBe('Parte II');
		expect(component.isLastSection()).toBe(true);
		expect(nextButton()).toBeNull();
		expect(component.next()).toBe(false);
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
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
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
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		await open(new Uint8Array([1, 2, 3]));

		expect(element.querySelector('[role="alert"] a')).not.toBeNull();
		expect(component.isLastSection()).toBe(true);
		expect(component.next()).toBe(false);
	});

	it('lands on the target of a link when no section has paragraphs', async () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const line = '<div>palavra palavra palavra</div>';
		const section = (body: string) =>
			`<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`;
		await open(
			createEpub('navigation', {
				'text/letter.xhtml': section(
					`${line.repeat(900)}<div><a href="salt.xhtml#target">ir</a></div>`,
				),
				'text/salt.xhtml': section(
					`${line.repeat(120)}<div id="target">alvo</div>${line.repeat(120)}`,
				),
			}),
		);
		fixture.autoDetectChanges();
		component.next();
		await wait(100);
		window.scrollTo(0, document.documentElement.scrollHeight);
		await wait(200);
		expect(window.scrollY).toBeGreaterThan(5000);

		element.querySelector<HTMLElement>('a[href^="#"]')?.click();
		await wait(300);
		const target = [...element.querySelectorAll('.html-content div')].find(
			(div) => div.textContent === 'alvo',
		);
		expect(target?.getBoundingClientRect().top).toBeCloseTo(0, 0);
		window.scrollTo(0, 0);
	});

	describe('paragraph being read', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const paragraphs = () =>
			element.querySelectorAll<HTMLElement>('.html-content p');
		/** Part of the paragraph above the middle of the screen. */
		const readPart = () => {
			const { top, height } = paragraphs()[60].getBoundingClientRect();
			return (window.innerHeight / 2 - top) / height;
		};
		const longText = Array.from(
			{ length: 100 },
			(_, i) => `<p>${'palavra '.repeat(i < 50 ? 1 : 80)}</p>`,
		).join('');

		beforeEach(async () => {
			TestBed.inject(SettingsService).resetSettings();
			element.style.width = '800px';
			document.body.style.paddingBottom = '100vh';
			await open(
				createEpub('navigation', {
					'text/letter.xhtml': `<html xmlns="http://www.w3.org/1999/xhtml"><body>${longText}</body></html>`,
				}),
			);
			fixture.autoDetectChanges();
			component.next();
			await wait(600);
			const { top, height } = paragraphs()[60].getBoundingClientRect();
			window.scrollBy(0, top + height / 2 - window.innerHeight / 2);
			await wait(200);
			expect(readPart()).toBeCloseTo(0.5, 1);
		});

		afterEach(() => {
			TestBed.inject(SettingsService).resetSettings();
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});

		it('stays in place when the text settings or the width change', async () => {
			TestBed.inject(SettingsService).updateSettings({
				fontSize: 30,
				lineHeight: 2.4,
			});
			await wait(300);
			expect(readPart()).toBeCloseTo(0.5, 1);

			element.style.width = '300px';
			await wait(300);
			expect(readPart()).toBeCloseTo(0.5, 1);
		});

		it('stays in place in a text without paragraphs', async () => {
			for (const paragraph of paragraphs()) {
				const div = document.createElement('div');
				div.textContent = 'palavra '.repeat(40);
				paragraph.replaceWith(div);
			}
			await wait(200);
			const container =
				element.querySelector<HTMLElement>('.html-content');
			const part = () => {
				const { top, height } = (
					container as HTMLElement
				).getBoundingClientRect();
				return (window.innerHeight / 2 - top) / height;
			};
			window.scrollTo(0, document.documentElement.scrollHeight / 2);
			await wait(200);
			const before = part();
			expect(before).toBeCloseTo(0.5, 0);

			TestBed.inject(SettingsService).updateSettings({ fontSize: 30 });
			await wait(300);
			expect(part()).toBeCloseTo(before, 1);
		});

		it('is forgotten when another section opens, which starts at the top', async () => {
			component.next();
			await wait(300);
			expect(heading()).toBe('3. Sal e ferrugem');
			expect(window.scrollY).toBe(0);
		});
	});
});
