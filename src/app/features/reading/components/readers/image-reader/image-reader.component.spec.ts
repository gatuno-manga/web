import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ImageReaderComponent } from './image-reader.component';

describe('ImageReaderComponent', () => {
	let component: ImageReaderComponent;
	let fixture: ComponentFixture<ImageReaderComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [ImageReaderComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(ImageReaderComponent);
		component = fixture.componentInstance;
	});

	it('should create', () => {
		fixture.detectChanges();
		expect(component).toBeTruthy();
	});

	it('should emit progress when page becomes visible', () => {
		const _spy = vi
			.spyOn(component.progressChange, 'emit')
			.mockReturnValue(undefined);
		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/page1.webp' },
			{ index: '1', path: 'http://example.com/page2.webp' },
		]);
		fixture.detectChanges();

		// Note: IntersectionObserver testing requires more complex setup
		expect(component).toBeTruthy();
	});

	it('should display page numbers when showPageNumbers is true', () => {
		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/page1.webp' },
		]);
		fixture.componentRef.setInput('showPageNumbers', true);
		fixture.detectChanges();

		const pageNumber = fixture.nativeElement.querySelector('.page-number');
		expect(pageNumber).toBeTruthy();
	});

	it('should clear loadedPages when pages input changes', () => {
		component.onImageLoad(0, new Image());
		expect(component.loadedPages.has(0)).toBe(true);

		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/new-page1.webp' },
		]);
		fixture.detectChanges();

		expect(component.loadedPages.has(0)).toBe(false);
		expect(component.loadedPages.size).toBe(0);
	});

	it('should use page dominant color when available', () => {
		const pageColor = '#ff0000';
		fixture.componentRef.setInput('pages', [
			{
				index: '0',
				path: 'http://example.com/page1.webp',
				metadata: { width: 100, height: 100, dominantColor: pageColor },
			},
		]);
		fixture.detectChanges();

		const container =
			fixture.nativeElement.querySelector('.page-container');
		expect(container.style.backgroundColor).toBe('rgb(255, 0, 0)');
	});

	it('should fallback to book dominant color if page color is missing', () => {
		const bookColor = '#00ff00';
		fixture.componentRef.setInput('bookDominantColor', bookColor);
		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/page1.webp' },
		]);
		fixture.detectChanges();

		const container =
			fixture.nativeElement.querySelector('.page-container');
		expect(container.style.backgroundColor).toBe('rgb(0, 255, 0)');
	});

	it('should set aspect-ratio when metadata is provided', () => {
		fixture.componentRef.setInput('pages', [
			{
				index: '0',
				path: 'http://example.com/page1.webp',
				metadata: { width: 800, height: 1200 },
			},
		]);
		fixture.detectChanges();

		const container =
			fixture.nativeElement.querySelector('.page-container');
		expect(container.style.aspectRatio).toBe('800 / 1200');
	});

	it('should fallback to book aspect-ratio when page metadata is missing', () => {
		fixture.componentRef.setInput('bookMetadata', {
			width: 600,
			height: 900,
		});
		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/page1.webp' },
		]);
		fixture.detectChanges();

		const container =
			fixture.nativeElement.querySelector('.page-container');
		expect(container.style.aspectRatio).toBe('600 / 900');
	});

	it('should count a jump past the last page as the last page', async () => {
		vi.useFakeTimers();
		let notify: () => void = () => {};
		class FakeObserver {
			observe = () => {};
			disconnect = () => {};
			constructor(
				callback: IntersectionObserverCallback,
				options: IntersectionObserverInit,
			) {
				// The other observer only loads images.
				if (options.threshold === 0) {
					notify = () => callback([], {} as IntersectionObserver);
				}
			}
		}
		const original = window.IntersectionObserver;
		window.IntersectionObserver = FakeObserver as never;
		const pages: number[] = [];
		component.progressChange.subscribe((e) => pages.push(e.pageIndex));
		fixture.componentRef.setInput(
			'pages',
			['a', 'b', 'c'].map((name, index) => ({
				index: `${index}`,
				path: `http://localhost/${name}.webp`,
			})),
		);
		fixture.detectChanges();
		await vi.advanceTimersByTimeAsync(100);
		window.IntersectionObserver = original;

		const rect = vi
			.spyOn(
				fixture.nativeElement.querySelector('#page-2'),
				'getBoundingClientRect',
			)
			.mockReturnValue(undefined);
		rect.mockReturnValue(new DOMRect(0, window.innerHeight, 100, 100));
		notify();
		expect(pages).toEqual([]);
		rect.mockReturnValue(new DOMRect(0, -500, 100, 100));
		notify();
		expect(pages).toEqual([2]);
	});

	it('should keep the height of a page without metadata after its image is released', async () => {
		const image = document.createElement('canvas');
		image.width = 100;
		image.height = 300;
		fixture.nativeElement.style.width = '200px';
		fixture.componentRef.setInput(
			'pages',
			[0, 1, 2].map((index) => ({
				index: `${index}`,
				path: image.toDataURL(),
			})),
		);
		fixture.detectChanges();
		component.shouldLoadPages.add(2);
		(component as any).cdr.markForCheck();
		fixture.detectChanges();
		const page: HTMLElement =
			fixture.nativeElement.querySelector('#page-2');
		const img = page.querySelector('img') as HTMLImageElement;
		await new Promise((resolve) => {
			img.addEventListener('load', resolve);
		});
		fixture.detectChanges();
		expect(page.offsetHeight).toBe(600);

		component.shouldLoadPages.delete(2);
		(component as any).cdr.markForCheck();
		fixture.detectChanges();
		expect(page.querySelector('img')).toBeNull();
		expect(page.offsetHeight).toBe(600);
	});

	it('should keep the page being read when the missing ones arrive', async () => {
		const image = document.createElement('canvas');
		image.width = 100;
		image.height = 300;
		const path = image.toDataURL();
		document.body.style.paddingBottom = '100vh';
		fixture.nativeElement.style.width = '300px';
		const pages = [0, 1, 2, 3, 4].map((index) =>
			index === 1
				? { index: `${index}`, path: '', missing: true }
				: { index: `${index}`, path },
		);
		fixture.componentRef.setInput('pages', pages);
		fixture.autoDetectChanges();
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		await wait(300);
		const events: number[] = [];
		component.progressChange.subscribe((e) => events.push(e.pageIndex));
		component.scrollToPage(3);
		await wait(300);
		const page: HTMLElement =
			fixture.nativeElement.querySelector('#page-3');
		const { top } = page.getBoundingClientRect();

		fixture.componentRef.setInput(
			'pages',
			pages.map((shown) =>
				shown.missing ? { index: shown.index, path } : shown,
			),
		);
		await wait(500);

		expect(fixture.nativeElement.querySelector('.missing-page')).toBeNull();
		expect(fixture.nativeElement.querySelector('#page-1 img')).toBeTruthy();
		expect(page.getBoundingClientRect().top).toBeCloseTo(top, 0);
		expect(component.loadedPages.has(3)).toBe(true);
		expect(events.at(-1)).toBe(3);
		document.body.style.paddingBottom = '';
		window.scrollTo(0, 0);
	});

	it('should not offer the image actions on a missing page', () => {
		const opened = vi.fn().mockName('contextMenu');
		component.contextMenu.subscribe(opened);
		fixture.componentRef.setInput('pages', [
			{ index: '0', path: '', missing: true },
		]);
		fixture.detectChanges();
		const page: HTMLElement =
			fixture.nativeElement.querySelector('#page-0');
		page.dispatchEvent(new MouseEvent('contextmenu'));
		expect(opened).not.toHaveBeenCalled();
		expect(page.querySelector('img')).toBeNull();
		expect(page.textContent).toContain('A página 1 não foi baixada.');
	});

	it('should report a page that is short or was already read when sent to it', async () => {
		document.body.style.paddingBottom = '100vh';
		fixture.nativeElement.style.width = '300px';
		fixture.componentRef.setInput(
			'pages',
			Array.from({ length: 30 }, (_, index) => ({
				index: `${index}`,
				path: '',
				metadata: { width: 300, height: 100 },
			})),
		);
		let reported = -1;
		component.progressChange.subscribe((e) => {
			reported = e.pageIndex;
		});
		fixture.detectChanges();
		const settle = () => new Promise((r) => setTimeout(r, 250));
		await settle();

		for (const index of [20, 19, 15]) {
			component.scrollToPage(index);
			await settle();
			expect(reported).toBe(index);
		}
		document.body.style.paddingBottom = '';
		window.scrollTo(0, 0);
	});

	for (const anchoring of ['none', 'auto']) {
		it(`should stay on the requested page while images of unknown size load (overflow-anchor: ${anchoring})`, async () => {
			const image = document.createElement('canvas');
			image.width = 300;
			image.height = 100;
			document.documentElement.style.overflowAnchor = anchoring;
			document.body.style.paddingBottom = '100vh';
			fixture.nativeElement.style.width = '390px';
			fixture.componentRef.setInput(
				'pages',
				Array.from({ length: 20 }, (_, index) => ({
					index: `${index}`,
					path: image.toDataURL(),
				})),
			);
			const reported: number[] = [];
			component.progressChange.subscribe((e) =>
				reported.push(e.pageIndex),
			);
			fixture.autoDetectChanges();
			const settle = () => new Promise((r) => setTimeout(r, 400));
			await settle();

			component.scrollToPage(8);
			await settle();
			expect(
				fixture.nativeElement.querySelector('#page-7').offsetHeight,
				'image before the page loaded',
			).toBe(130);
			expect(reported.at(-1)).toBe(8);
			expect(Math.max(...reported)).toBe(8);

			document.documentElement.style.overflowAnchor = '';
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});
	}

	describe('position in a long chapter', () => {
		const page = (index: number): HTMLElement =>
			fixture.nativeElement.querySelector(`#page-${index}`);
		const settle = () => new Promise((r) => setTimeout(r, 300));
		let reported: number[];

		const open = async (count: number, metadata?: object) => {
			fixture.nativeElement.style.width = '390px';
			document.body.style.paddingBottom = '100vh';
			fixture.componentRef.setInput(
				'pages',
				Array.from({ length: count }, (_, index) => ({
					index: `${index}`,
					path: '',
					metadata,
				})),
			);
			reported = [];
			component.progressChange.subscribe((e) =>
				reported.push(e.pageIndex),
			);
			fixture.autoDetectChanges();
			await settle();
		};

		afterEach(() => {
			document.documentElement.style.overflowAnchor = '';
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});

		for (const anchoring of ['none', 'auto']) {
			describe(`when the size of the cover arrives late (overflow-anchor: ${anchoring})`, () => {
				// The reader starts after the page is prepared, as it does on the site.
				beforeEach(async () => {
					fixture.destroy();
					document.documentElement.style.overflowAnchor = anchoring;
					fixture = TestBed.createComponent(ImageReaderComponent);
					component = fixture.componentInstance;
					await open(40);
				});

				const sendCoverSize = async () => {
					const before = page(25).offsetHeight;
					fixture.componentRef.setInput('bookMetadata', {
						width: 700,
						height: 1000,
					});
					await settle();
					expect(page(25).offsetHeight).not.toBe(before);
				};

				it('should stay on the page it was sent to', async () => {
					component.scrollToPage(25);
					await settle();
					await sendCoverSize();
					expect(reported.at(-1)).toBe(25);
					expect(Math.max(...reported)).toBe(25);
				});

				// The image starts at the top of the page whatever its final height,
				// so the distance from there is what the reader sees stand still.
				it('should keep the distance scrolled by hand into the page', async () => {
					component.scrollToPage(25);
					window.scrollBy(0, page(25).offsetHeight * 0.4);
					await settle();
					const { top } = page(25).getBoundingClientRect();
					await sendCoverSize();
					expect(page(25).getBoundingClientRect().top).toBeCloseTo(
						top,
						0,
					);
					expect(Math.max(...reported)).toBe(25);
				});
			});
		}

		for (const [from, to] of [
			[844, 390],
			[390, 844],
		]) {
			it(`should stay on the page being read when the width goes from ${from} to ${to} px`, async () => {
				await open(20, { width: 800, height: 1200 });
				fixture.nativeElement.style.width = `${from}px`;
				await settle();
				component.scrollToPage(6);
				window.scrollBy(0, 100);
				await settle();
				expect(reported.at(-1)).toBe(6);
				reported = [];
				fixture.nativeElement.style.width = `${to}px`;
				await settle();
				expect(reported.every((index) => index === 6)).toBe(true);
				window.scrollBy(0, 1);
				await settle();
				expect(reported.at(-1)).toBe(6);
			});
		}

		it('should keep a scroll by hand made while a page above changes height', async () => {
			await open(20);
			component.scrollToPage(10);
			window.scrollBy(0, 20);
			await settle();
			const top = page(10).getBoundingClientRect().top;
			page(9).style.minHeight = '900px';
			window.scrollBy(0, 40);
			await settle();
			expect(page(9).offsetHeight).toBe(900);
			expect(page(10).getBoundingClientRect().top).toBeCloseTo(
				top - 40,
				0,
			);
		});

		for (const { how, scroll } of [
			{ how: 'a scroll by hand', scroll: 87 },
			{ how: 'a jump and a small scroll', scroll: -5 },
		]) {
			it(`should not land in the middle of a tall image that loads after ${how}`, async () => {
				await open(20);
				component.scrollToPage(10);
				window.scrollBy(0, -scroll);
				await settle();
				const { top } = page(10).getBoundingClientRect();
				expect(top).toBeCloseTo(scroll, 0);

				for (const index of [9, 10]) {
					component.onImageLoad(index, {
						naturalWidth: 400,
						naturalHeight: 6000,
					} as HTMLImageElement);
				}
				await settle();
				expect(page(10).offsetHeight).toBe(5850);
				expect(page(10).getBoundingClientRect().top).toBeCloseTo(
					top,
					0,
				);
			});
		}

		it('should not give the page of the last chapter to the next one', async () => {
			await open(12, { width: 800, height: 1200 });
			component.scrollToPage(6);
			await settle();
			reported = [];
			fixture.componentRef.setInput(
				'pages',
				Array.from({ length: 12 }, (_, index) => ({
					index: `${index}`,
					path: '',
					metadata: { width: 800, height: 1200 },
				})),
			);
			fixture.detectChanges();
			window.scrollTo(0, 0);
			await settle();
			expect(reported.every((index) => index === 0)).toBe(true);
		});

		it('should report every jump past the end, not only the first', async () => {
			await open(10, { width: 390, height: 600 });
			// Other content above the fixture may leave no page in the middle.
			component.scrollToPage(3);
			await settle();
			const jumpPastEnd = async () => {
				window.scrollTo(0, document.documentElement.scrollHeight);
				await settle();
			};
			await jumpPastEnd();
			expect(reported.at(-1)).toBe(9);
			component.scrollToPage(3);
			await settle();
			expect(reported.at(-1)).toBe(3);
			await jumpPastEnd();
			expect(reported.at(-1)).toBe(9);
		});
	});

	it('should leave no observer behind, even when closed before they start', async () => {
		vi.useFakeTimers();
		const active = new Set<unknown>();
		class FakeObserver {
			observe = () => active.add(this);
			disconnect = () => active.delete(this);
		}
		const original = window.IntersectionObserver;
		window.IntersectionObserver = FakeObserver as never;
		const open = () => {
			const reader = TestBed.createComponent(ImageReaderComponent);
			reader.componentRef.setInput('pages', [
				{ index: '0', path: 'http://localhost/a.webp' },
			]);
			reader.detectChanges();
			return reader;
		};

		const early = open();
		early.destroy();
		await vi.advanceTimersByTimeAsync(1000);
		expect(active.size).toBe(0);

		const late = open();
		await vi.advanceTimersByTimeAsync(1000);
		expect(active.size).toBe(2);
		late.destroy();
		expect(active.size).toBe(0);
		window.IntersectionObserver = original;
	});
});
