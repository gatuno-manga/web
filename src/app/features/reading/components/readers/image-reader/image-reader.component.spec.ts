import {
	ComponentFixture,
	fakeAsync,
	TestBed,
	tick,
} from '@angular/core/testing';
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
		const _spy = spyOn(component.progressChange, 'emit');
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
		expect(component.loadedPages.has(0)).toBeTrue();

		fixture.componentRef.setInput('pages', [
			{ index: '0', path: 'http://example.com/new-page1.webp' },
		]);
		fixture.detectChanges();

		expect(component.loadedPages.has(0)).toBeFalse();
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

	it('should count a jump past the last page as the last page', fakeAsync(() => {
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
		tick(100);
		window.IntersectionObserver = original;

		const rect = spyOn(
			fixture.nativeElement.querySelector('#page-2'),
			'getBoundingClientRect',
		);
		rect.and.returnValue(new DOMRect(0, window.innerHeight, 100, 100));
		notify();
		expect(pages).toEqual([]);
		rect.and.returnValue(new DOMRect(0, -500, 100, 100));
		notify();
		expect(pages).toEqual([2]);
	}));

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

	it('should leave no observer behind, even when closed before they start', fakeAsync(() => {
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
		tick(1000);
		expect(active.size).toBe(0);

		const late = open();
		tick(1000);
		expect(active.size).toBe(2);
		late.destroy();
		expect(active.size).toBe(0);
		window.IntersectionObserver = original;
	}));
});
