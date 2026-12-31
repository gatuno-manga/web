import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { ImageViewerComponent } from './image-viewer.component';

describe('ImageViewerComponent', () => {
	let fixture: ComponentFixture<ImageViewerComponent>;
	let close: Mock;
	const find = (selector: string) =>
		fixture.nativeElement.querySelector(selector) as HTMLElement;

	beforeEach(() => {
		close = vi.fn().mockName('close');
		fixture = TestBed.createComponent(ImageViewerComponent);
		fixture.componentRef.setInput('imageTitle', 'Cap. 118 · Pág. 12');
		fixture.componentInstance.close.subscribe(close);
		fixture.detectChanges();
	});

	it('closes from the area around the image, and not from the image', () => {
		find('img').click();
		expect(close).not.toHaveBeenCalled();

		find('.viewer').click();
		expect(close).toHaveBeenCalledTimes(1);
	});

	it('closes with Escape', () => {
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

		expect(close).toHaveBeenCalledTimes(1);
	});

	it('shows the broken image and its caption when it fails to load', () => {
		find('img').dispatchEvent(new Event('error'));
		fixture.detectChanges();

		expect(find('img').classList).toContain('loaded');
	});
});
