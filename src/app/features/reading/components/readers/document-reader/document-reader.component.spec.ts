import { provideHttpClient, withXhr } from '@angular/common/http';
import { Component, input } from '@angular/core';
import {
	ComponentFixture,
	fakeAsync,
	TestBed,
	tick,
} from '@angular/core/testing';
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
		const spy = spyOn(component.pageChange, 'emit');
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

	it('should leave no observer behind, even when closed before they start', fakeAsync(() => {
		const active = new Set<unknown>();
		class FakeObserver {
			observe = () => active.add(this);
			disconnect = () => active.delete(this);
		}
		const original = window.IntersectionObserver;
		window.IntersectionObserver = FakeObserver as never;
		const open = () => {
			const reader = TestBed.createComponent(DocumentReaderComponent);
			spyOn<any>(
				reader.componentInstance,
				'loadPdfComponent',
			).and.resolveTo();
			reader.detectChanges();
			reader.componentInstance.pdfPageComponent.set(EmptyPage);
			reader.componentInstance.onPdfLoaded({ numPages: 2 } as any);
			reader.detectChanges();
			return reader;
		};

		const early = open();
		early.destroy();
		tick(1000);
		expect(active.size).toBe(0);

		const late = open();
		tick(1000);
		expect(active.size).toBe(1);
		late.destroy();
		expect(active.size).toBe(0);
		window.IntersectionObserver = original;
	}));

	it('should not look for the pages to draw after it closes', fakeAsync(() => {
		fixture.detectChanges();
		const update = spyOn<any>(component, 'updateVisiblePages');
		component.onScroll();
		fixture.destroy();
		tick(1000);
		expect(update).not.toHaveBeenCalled();
	}));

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
			spyOn<any>(component, 'loadPdfComponent').and.resolveTo();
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
			expect(component.isPageVisible(19)).toBeFalse();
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
			expect(component.isPageVisible(17)).toBeTrue();
			expect(component.isPageVisible(19)).toBeTrue();
			expect(component.isPageVisible(5)).toBeFalse();

			page(4).scrollIntoView();
			(component as any).updateVisiblePages();
			expect(component.isPageVisible(4)).toBeTrue();
			expect(component.isPageVisible(1)).toBeTrue();
			expect(component.isPageVisible(19)).toBeFalse();
		});
	});
});
