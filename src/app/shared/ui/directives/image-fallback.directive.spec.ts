import {
	Component,
	provideZonelessChangeDetection,
	signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ImageFallbackDirective } from './image-fallback.directive';

const BROKEN = 'data:image/png;base64,AAAA';
const VALID =
	'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

@Component({
	template: `<img [src]="src()" alt="Capa" width="20" height="30" loading="lazy" appImageFallback />`,
	imports: [ImageFallbackDirective],
})
class HostComponent {
	src = signal(BROKEN);
}

describe('ImageFallbackDirective', () => {
	let fixture: ComponentFixture<HostComponent>;
	let img: HTMLImageElement;

	const next = (event: 'load' | 'error') =>
		new Promise((resolve) =>
			img.addEventListener(event, resolve, { once: true }),
		);

	beforeEach(async () => {
		TestBed.configureTestingModule({
			imports: [HostComponent],
			providers: [provideZonelessChangeDetection()],
		});
		fixture = TestBed.createComponent(HostComponent);
		img = fixture.nativeElement.querySelector('img');
		const failed = next('error');
		fixture.detectChanges();
		await failed;
	});

	it('hides an image that failed, so the placeholder shows', () => {
		expect(getComputedStyle(img).visibility).toBe('hidden');
	});

	it('shows a lazy image again once its new source loads', async () => {
		const loaded = next('load');
		fixture.componentInstance.src.set(VALID);
		fixture.detectChanges();
		await loaded;

		expect(getComputedStyle(img).visibility).toBe('visible');
	});
});
