import { Component, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ImageRevealDirective } from './image-reveal.directive';

const PIXEL =
	'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
/** An address that never answers would keep the browser waiting. */
const NEVER = '';

@Component({
	imports: [ImageRevealDirective],
	template: '<img [src]="src" appImageReveal alt="" />',
})
class HostComponent {
	src = NEVER;
	reveal = viewChild.required(ImageRevealDirective);
}

describe('ImageRevealDirective', () => {
	let fixture: ComponentFixture<HostComponent>;
	const image = () =>
		fixture.nativeElement.querySelector('img') as HTMLImageElement;
	const patience = () => new Promise((resolve) => setTimeout(resolve, 130));

	const render = async (src: string) => {
		fixture = TestBed.createComponent(HostComponent);
		fixture.componentInstance.src = src;
		fixture.detectChanges();
		await patience();
		fixture.detectChanges();
	};

	it('does not hide an image that arrives at once', async () => {
		await render(PIXEL);

		expect(image().classList.contains('image-reveal--pending')).toBe(false);
	});

	it('hides an image that takes long, until it arrives', async () => {
		await render(NEVER);
		expect(image().classList.contains('image-reveal--pending')).toBe(true);

		image().dispatchEvent(new Event('load'));
		fixture.detectChanges();

		expect(image().classList.contains('image-reveal--pending')).toBe(false);
	});

	it('keeps the placeholder when the image fails', async () => {
		await render(NEVER);

		image().dispatchEvent(new Event('error'));
		fixture.detectChanges();

		expect(fixture.componentInstance.reveal().pending()).toBe(true);
	});
});
