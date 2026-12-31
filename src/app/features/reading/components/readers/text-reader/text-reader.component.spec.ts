import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SettingsService } from '@features/user/services/settings.service';
import { TextReaderComponent } from './text-reader.component';

describe('TextReaderComponent', () => {
	let component: TextReaderComponent;
	let fixture: ComponentFixture<TextReaderComponent>;
	let settingsService: SettingsService;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [TextReaderComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(TextReaderComponent);
		component = fixture.componentInstance;
		settingsService = TestBed.inject(SettingsService);
	});

	it('should create', () => {
		fixture.detectChanges();
		expect(component).toBeTruthy();
	});

	it('should render markdown content', () => {
		fixture.componentRef.setInput('content', '# Hello World');
		fixture.componentRef.setInput('format', 'markdown');
		fixture.detectChanges();

		const container =
			fixture.nativeElement.querySelector('.markdown-content');
		expect(container).toBeTruthy();
	});

	it('should render html content', () => {
		fixture.componentRef.setInput('content', '<p>Hello World</p>');
		fixture.componentRef.setInput('format', 'html');
		fixture.detectChanges();

		const container = fixture.nativeElement.querySelector('.html-content');
		expect(container).toBeTruthy();
	});

	it('should render plain text content', () => {
		fixture.componentRef.setInput('content', 'Hello World');
		fixture.componentRef.setInput('format', 'plain');
		fixture.detectChanges();

		const container = fixture.nativeElement.querySelector('.plain-content');
		expect(container).toBeTruthy();
		expect(container.textContent).toContain('Hello World');
	});

	it('should expose a textStyle compatibility API', () => {
		fixture.detectChanges();

		expect(component.textStyle()).toEqual(
			expect.objectContaining({
				'font-size': expect.any(String),
				'font-family': expect.any(String),
				'line-height': expect.any(String),
				'letter-spacing': expect.any(String),
				'text-align': expect.any(String),
			}),
		);
	});

	it('should apply settings updates through textStyle', () => {
		fixture.detectChanges();

		settingsService.updateSettings({
			fontSize: 22,
			fontFamily: 'Georgia, serif',
			lineHeight: 2,
			letterSpacing: 1.5,
			textAlign: 'left',
		});
		fixture.detectChanges();

		const style = component.textStyle();
		const container = fixture.nativeElement.querySelector(
			'.text-reader-container',
		);

		expect(style).toEqual(
			expect.objectContaining({
				'font-size': '22px',
				'font-family': 'Georgia, serif',
				'line-height': '2',
				'letter-spacing': '1.5px',
				'text-align': 'left',
			}),
		);
		expect(container.style.fontSize).toBe('22px');
		expect(container.style.fontFamily).toContain('Georgia');
		expect(container.style.lineHeight).toBe('2');
		expect(container.style.letterSpacing).toBe('1.5px');
		expect(container.style.textAlign).toBe('left');
	});

	const shownFont = () =>
		fixture.nativeElement.querySelector('.text-reader-container').style
			.fontFamily;

	it('does not swap the font of a chapter already being read', async () => {
		vi.spyOn(document.fonts, 'load').mockReturnValue(new Promise(() => {}));
		settingsService.updateSettings({ fontFamily: "'Literata', serif" });

		fixture.detectChanges();
		await new Promise((resolve) => setTimeout(resolve, 450));
		fixture.detectChanges();
		expect(shownFont()).toBe('serif');

		settingsService.updateSettings({ fontFamily: "'Lexend', sans-serif" });
		fixture.detectChanges();
		expect(shownFont()).toContain('Lexend');
	});

	it('uses the chosen font when it arrives in time', async () => {
		vi.spyOn(document.fonts, 'load').mockResolvedValue([]);
		settingsService.updateSettings({ fontFamily: "'Literata', serif" });

		fixture.detectChanges();
		await new Promise((resolve) => setTimeout(resolve, 450));
		fixture.detectChanges();

		expect(shownFont()).toContain('Literata');
	});

	it('should calculate virtual pages based on word count', () => {
		// 600 words should result in 2 virtual pages (300 words per page)
		const words = Array(600).fill('word').join(' ');
		fixture.componentRef.setInput('content', words);
		component.ngOnInit();

		expect(component.getVirtualPages()).toBe(2);
	});

	it('should open the chapter with its title and reading time', () => {
		fixture.componentRef.setInput('title', 'A cidade sob a neve');
		fixture.componentRef.setInput('chapterLabel', 'Capítulo 12');
		fixture.componentRef.setInput('languageCode', 'pt-BR');
		fixture.componentRef.setInput('content', 'palavra '.repeat(800));
		fixture.detectChanges();

		const article = fixture.nativeElement.querySelector('article');
		expect(article.lang).toBe('pt-BR');
		expect(article.querySelector('h1').textContent.trim()).toBe(
			'A cidade sob a neve',
		);
		expect(
			article
				.querySelector('.opening p')
				.textContent.replace(/\s+/g, ' '),
		).toContain('Capítulo 12 · cerca de 4 min de leitura');
	});

	it('should move the reading ruler one line at a time', () => {
		settingsService.updateSettings({
			readingRuler: true,
			fontSize: 20,
			lineHeight: 1,
		});
		// Between two paragraphs there is no line to snap to.
		vi.spyOn(document, 'caretPositionFromPoint').mockReturnValue(null);
		fixture.componentRef.setInput('format', 'plain');
		fixture.componentRef.setInput('content', 'linha de texto\n'.repeat(80));
		fixture.detectChanges();
		const top = () =>
			fixture.nativeElement
				.querySelector('.ruler')
				.getBoundingClientRect().top;

		component.moveRuler(1);
		const first = top();
		component.moveRuler(1);
		expect(Math.round(top() - first)).toBe(20);
		settingsService.resetSettings();
	});

	describe('position measured in pages', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

		beforeEach(async () => {
			settingsService.resetSettings();
			fixture.nativeElement.style.width = '800px';
			document.body.style.paddingBottom = '100vh';
			fixture.componentRef.setInput('format', 'html');
			fixture.componentRef.setInput(
				'content',
				`<p>${'palavra '.repeat(67)}</p>`.repeat(100),
			);
			fixture.autoDetectChanges();
			await wait(600);
		});

		afterEach(() => {
			settingsService.resetSettings();
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});

		it('should report the page it was sent to, from the first to the last', async () => {
			const total = component.getVirtualPages();
			expect(total).toBe(23);
			let reported = -1;
			component.progressChange.subscribe((event) => {
				reported = event.pageIndex;
			});

			const pages = Array.from({ length: total }, (_, page) => page);
			const landed: number[] = [];
			// From the end, so that the first page needs a scroll too.
			for (const page of [...pages].reverse()) {
				component.scrollToPage(page);
				await wait(60);
				landed.unshift(reported);
			}
			expect(landed).toEqual(pages);
		});
	});

	describe('paragraph being read', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const paragraph = (): HTMLElement =>
			fixture.nativeElement.querySelectorAll('.html-content p')[60];
		/** Part of the paragraph above the middle of the screen. */
		const readPart = () => {
			const { top, height } = paragraph().getBoundingClientRect();
			return (window.innerHeight / 2 - top) / height;
		};

		beforeEach(async () => {
			settingsService.resetSettings();
			fixture.nativeElement.style.width = '800px';
			document.body.style.paddingBottom = '100vh';
			fixture.componentRef.setInput('format', 'html');
			fixture.componentRef.setInput(
				'content',
				// Lengths that differ make a position in % point elsewhere.
				Array.from(
					{ length: 100 },
					(_, i) => `<p>${'palavra '.repeat(i < 50 ? 1 : 80)}</p>`,
				).join(''),
			);
			fixture.autoDetectChanges();
			await wait(600);
			const { top, height } = paragraph().getBoundingClientRect();
			window.scrollBy(0, top + height / 2 - window.innerHeight / 2);
			await wait(200);
			expect(readPart()).toBeCloseTo(0.5, 1);
		});

		afterEach(() => {
			settingsService.resetSettings();
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});

		it('should stay in place when the text settings change', async () => {
			const before = paragraph().offsetHeight;
			settingsService.updateSettings({ fontSize: 30, lineHeight: 2.4 });
			await wait(300);
			expect(paragraph().offsetHeight).toBeGreaterThan(before * 1.5);
			expect(readPart()).toBeCloseTo(0.5, 1);
		});

		it('should keep the top of a paragraph whose image arrives', async () => {
			const { top } = paragraph().getBoundingClientRect();
			const image = document.createElement('div');
			image.style.height = '900px';
			paragraph().append(image);
			await wait(300);
			expect(paragraph().getBoundingClientRect().top).toBeCloseTo(top, 0);
		});

		it('should stay in place when the screen gets narrower', async () => {
			const before = paragraph().offsetHeight;
			fixture.nativeElement.style.width = '300px';
			await wait(300);
			expect(paragraph().offsetHeight).toBeGreaterThan(before * 1.5);
			expect(readPart()).toBeCloseTo(0.5, 1);
		});
	});
});
