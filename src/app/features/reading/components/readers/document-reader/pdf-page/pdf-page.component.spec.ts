import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PdfPageComponent } from './pdf-page.component';

let pageSize: { width: number; height: number };
const A4 = { width: 595, height: 842 };

describe('PdfPageComponent', () => {
	let fixture: ComponentFixture<PdfPageComponent>;
	const originalRatio = Object.getOwnPropertyDescriptor(
		window,
		'devicePixelRatio',
	) as PropertyDescriptor;

	const render = async (columnWidth: number, pixelRatio: number) => {
		Object.defineProperty(window, 'devicePixelRatio', {
			configurable: true,
			value: pixelRatio,
		});
		fixture = TestBed.createComponent(PdfPageComponent);
		fixture.nativeElement.style.width = `${columnWidth}px`;
		fixture.componentRef.setInput('src', {
			numPages: 1,
			getPage: async () => ({
				getViewport: ({ scale }: { scale: number }) => ({
					width: pageSize.width * scale,
					height: pageSize.height * scale,
				}),
				render: () => ({
					cancel: () => {},
					promise: Promise.resolve(),
				}),
			}),
		});
		fixture.detectChanges();
		await fixture.whenStable();
		return canvas();
	};
	const canvas = (): HTMLCanvasElement =>
		fixture.nativeElement.querySelector('canvas');

	beforeEach(() => {
		pageSize = A4;
	});

	afterEach(() => {
		Object.defineProperty(window, 'devicePixelRatio', originalRatio);
	});

	it('should draw one canvas pixel per screen pixel on a dense screen', async () => {
		expect((await render(400, 2)).width).toBeCloseTo(800, -1);
		expect((await render(400, 3)).width).toBeCloseTo(1200, -1);
	});

	it('should not get less sharp on an ordinary screen', async () => {
		expect((await render(400, 1)).width).toBeCloseTo(600, -1);
	});

	it('should limit the memory of a canvas and keep the shape of the page', async () => {
		const { width, height } = await render(1140, 3);
		expect(width * height).toBeLessThanOrEqual(5_242_880);
		expect(width * height).toBeGreaterThan(5_000_000);
		expect(width / height).toBeCloseTo(A4.width / A4.height, 2);
	});

	it('should draw again at the new size when the zoom changes', async () => {
		await render(400, 2);
		fixture.nativeElement.style.width = '600px';
		fixture.componentRef.setInput('zoom', 150);
		fixture.detectChanges();
		await fixture.whenStable();
		expect(canvas().width).toBeCloseTo(1200, -1);
	});

	it('should not draw a very tall page with less detail than 1.5x', async () => {
		pageSize = { width: 800, height: 8000 };
		expect((await render(760, 2)).width).toBeCloseTo(1140, -1);
	});
});
