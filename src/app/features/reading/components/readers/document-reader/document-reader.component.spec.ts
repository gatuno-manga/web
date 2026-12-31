import { provideHttpClient, withXhr } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DocumentReaderComponent } from './document-reader.component';

@Component({ template: '' })
class EmptyPage {
	src = input<unknown>();
	page = input<unknown>();
	zoom = input<unknown>();
	onLoadComplete = input<unknown>();
	onError = input<unknown>();
}

describe('DocumentReaderComponent', () => {
	let component: DocumentReaderComponent;
	let fixture: ComponentFixture<DocumentReaderComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [DocumentReaderComponent],
			providers: [provideHttpClient(withXhr())],
		}).compileComponents();

		fixture = TestBed.createComponent(DocumentReaderComponent);
		component = fixture.componentInstance;
	});

	it('should create', () => {
		fixture.detectChanges();
		expect(component).toBeTruthy();
	});

	it('should display pdf viewer for pdf format', () => {
		fixture.componentRef.setInput('src', 'http://example.com/test.pdf');
		fixture.componentRef.setInput('format', 'pdf');
		fixture.detectChanges();

		expect(component.isPdfFormat).toBe(true);
	});

	it('should display unsupported message for epub format', () => {
		fixture.componentRef.setInput('src', 'http://example.com/test.epub');
		fixture.componentRef.setInput('format', 'epub');
		fixture.detectChanges();

		expect(component.isPdfFormat).toBe(false);
		const unsupported = fixture.nativeElement.querySelector(
			'.unsupported-format',
		);
		expect(unsupported).toBeTruthy();
	});

	it('should not emit page change on init before pdf loads, and should emit onPdfLoaded', () => {
		const spy = vi
			.spyOn(component.pageChange, 'emit')
			.mockReturnValue(undefined);
		fixture.componentRef.setInput('src', 'http://example.com/test.pdf');
		component.ngOnInit();

		expect(spy).not.toHaveBeenCalled();

		component.onPdfLoaded({ numPages: 10 } as any);
		expect(spy).toHaveBeenCalledWith({
			pageIndex: 0,
			totalPages: 10,
		});
	});

	it('should use initial page parameter', () => {
		fixture.componentRef.setInput('src', 'http://example.com/test.pdf');
		fixture.componentRef.setInput('initialPage', 5);
		component.ngOnInit();

		expect(component.getCurrentPage()).toBe(5);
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
			const reader = TestBed.createComponent(DocumentReaderComponent);
			vi.spyOn(
				reader.componentInstance as any,
				'loadPdfComponent',
			).mockResolvedValue(undefined);
			reader.detectChanges();
			reader.componentInstance.pdfPageComponent.set(EmptyPage);
			reader.componentInstance.onPdfLoaded({ numPages: 2 } as any);
			reader.detectChanges();
			return reader;
		};

		const early = open();
		early.destroy();
		await vi.advanceTimersByTimeAsync(1000);
		expect(active.size).toBe(0);

		const late = open();
		await vi.advanceTimersByTimeAsync(1000);
		expect(active.size).toBe(1);
		late.destroy();
		expect(active.size).toBe(0);
		window.IntersectionObserver = original;
	});

	it('should not look for the pages to draw after it closes', async () => {
		vi.useFakeTimers();
		fixture.detectChanges();
		const update = vi
			.spyOn(component as any, 'updateVisiblePages')
			.mockReturnValue(undefined);
		component.onScroll();
		fixture.destroy();
		update.mockClear();
		await vi.advanceTimersByTimeAsync(1000);
		expect(update).not.toHaveBeenCalled();
	});

	describe('pages of different sizes', () => {
		// Two portrait pages, wide ones, and a last one taller than the first.
		const sizes = [
			[600, 800],
			[600, 800],
			...Array.from({ length: 16 }, () => [1200, 400]),
			[600, 1600],
		];
		const page = (number: number): HTMLElement =>
			fixture.nativeElement.querySelector(`#page-${number - 1}`);

		beforeEach(async () => {
			fixture.nativeElement.style.width = '600px';
			fixture.componentRef.setInput('src', '/test.pdf');
			vi.spyOn(component as any, 'loadPdfComponent').mockResolvedValue(
				undefined,
			);
			fixture.detectChanges();
			component.pdfPageComponent.set(EmptyPage);
			component.onPdfLoaded({
				numPages: sizes.length,
				getPage: async (number: number) => ({
					getViewport: () => ({
						width: sizes[number - 1][0],
						height: sizes[number - 1][1],
					}),
				}),
			} as any);
			await fixture.whenStable();
			fixture.detectChanges();
		});

		afterEach(() => window.scrollTo(0, 0));

		it('should reserve the height of each page before it is drawn', () => {
			expect(component.isPageVisible(19)).toBe(false);
			expect(page(1).offsetHeight).toBe(800);
			expect(page(5).offsetHeight).toBe(200);
			expect(page(19).offsetHeight).toBe(1600);
		});

		it('should not let what a page shows change its height', () => {
			const content = document.createElement('div');
			content.style.height = '900px';
			page(1).append(content);
			expect(page(1).offsetHeight).toBe(800);
		});

		it('should draw the pages on the screen, whatever the size of the others', () => {
			page(17).scrollIntoView();
			(component as any).updateVisiblePages();
			expect(component.isPageVisible(17)).toBe(true);
			expect(component.isPageVisible(19)).toBe(true);
			expect(component.isPageVisible(5)).toBe(false);

			page(4).scrollIntoView();
			(component as any).updateVisiblePages();
			expect(component.isPageVisible(4)).toBe(true);
			expect(component.isPageVisible(1)).toBe(true);
			expect(component.isPageVisible(19)).toBe(false);
		});
	});

	describe('page sizes that arrive after the reader moved', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const page = (index: number): HTMLElement =>
			fixture.nativeElement.querySelector(`#page-${index}`);
		let reported: number[];
		let sendSizes: () => void;

		// A portrait cover, then pages with half of the height guessed from it.
		const open = async (initialPage: number, otherHeight = 400) => {
			fixture.nativeElement.style.width = '390px';
			document.body.style.paddingBottom = '100vh';
			fixture.componentRef.setInput('src', '/test.pdf');
			fixture.componentRef.setInput('initialPage', initialPage);
			vi.spyOn(component as any, 'loadPdfComponent').mockResolvedValue(
				undefined,
			);
			reported = [];
			component.pageChange.subscribe((e) => reported.push(e.pageIndex));
			fixture.autoDetectChanges();
			component.pdfPageComponent.set(EmptyPage);
			const sizesSent = new Promise<void>((resolve) => {
				sendSizes = resolve;
			});
			component.onPdfLoaded({
				numPages: 20,
				getPage: async (number: number) => {
					if (number > 1) await sizesSent;
					return {
						getViewport: () => ({
							width: 600,
							height: number === 1 ? 800 : otherHeight,
						}),
					};
				},
			} as any);
			await wait(300);
		};

		// Other specs may leave the page scrolled.
		beforeEach(() => window.scrollTo(0, 0));

		afterEach(() => {
			document.documentElement.style.overflowAnchor = '';
			document.body.style.paddingBottom = '';
			window.scrollTo(0, 0);
		});

		// Safari has no scroll anchoring; with it, the move must not count twice.
		for (const anchoring of ['none', 'auto']) {
			describe(`with overflow-anchor: ${anchoring}`, () => {
				// The reader starts after the page is prepared, as it does on the site.
				beforeEach(() => {
					fixture.destroy();
					document.documentElement.style.overflowAnchor = anchoring;
					fixture = TestBed.createComponent(DocumentReaderComponent);
					component = fixture.componentInstance;
				});

				it('should stay on the restored page and report no other', async () => {
					await open(10);
					expect(reported.at(-1)).toBe(9);
					sendSizes();
					await wait(300);
					expect(page(9).offsetHeight).toBe(260);
					expect(reported.at(-1)).toBe(9);
					expect(Math.max(...reported)).toBe(9);
				});

				it('should start a restored page at its top when it is tall', async () => {
					await open(10, 3000);
					sendSizes();
					await wait(300);
					expect(page(9).offsetHeight).toBe(1950);
					expect(
						Math.abs(page(9).getBoundingClientRect().top),
					).toBeLessThan(2);
				});

				// As on paper: the page keeps its top, and only its end moves.
				it('should keep the distance scrolled by hand into the page', async () => {
					await open(10, 3000);
					window.scrollBy(0, -60);
					await wait(200);
					sendSizes();
					await wait(300);
					expect(page(9).offsetHeight).toBe(1950);
					expect(page(9).getBoundingClientRect().top).toBeCloseTo(
						60,
						0,
					);
				});

				it('should stay at the end of a page that gets shorter than what was read of it', async () => {
					await open(10);
					const middle = window.innerHeight / 2;
					const { top, height } = page(5).getBoundingClientRect();
					window.scrollBy(0, top + height * 0.75 - middle);
					await wait(200);
					reported = [];
					sendSizes();
					await wait(300);
					const { bottom } = page(5).getBoundingClientRect();
					expect(Math.abs(bottom - middle)).toBeLessThan(2);
					expect(component.getCurrentPage()).toBe(6);
					expect(reported.every((index) => index === 5)).toBe(true);
				});
			});
		}

		for (const zoom of [50, 75, 150]) {
			it(`should stay on the page being read when the zoom goes to ${zoom}%`, async () => {
				await open(10, 800);
				sendSizes();
				await wait(300);
				window.scrollBy(0, 150);
				await wait(200);
				reported = [];
				fixture.componentRef.setInput('zoom', zoom);
				await wait(400);
				expect(page(9).offsetHeight).toBeCloseTo(5.2 * zoom, -1);
				expect(component.getCurrentPage()).toBe(10);
				expect(reported.every((index) => index === 9)).toBe(true);
			});
		}

		it('should stay on the page being read when the screen gets narrower', async () => {
			await open(10, 800);
			sendSizes();
			await wait(300);
			reported = [];
			fixture.nativeElement.style.width = '180px';
			await wait(400);
			expect(page(9).offsetHeight).toBe(240);
			expect(component.getCurrentPage()).toBe(10);
			expect(reported.every((index) => index === 9)).toBe(true);
		});

		it('should show the first page without waiting for the sizes', async () => {
			await open(1);
			expect(component.isPageVisible(1)).toBe(true);
			expect(page(0).offsetHeight).toBe(520);
			sendSizes();
			await wait(200);
			expect(window.scrollY).toBe(0);
		});
	});
});
