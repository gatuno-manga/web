import {
	afterNextRender,
	DestroyRef,
	Directive,
	ElementRef,
	inject,
	signal,
} from '@angular/core';

/** An image that arrives sooner, as one from the cache, just appears. */
const PATIENCE_MS = 100;

/**
 * Hides an image that is taking long, so that it fades in over a placeholder
 * instead of being painted in strips. Without JavaScript the image is not hidden.
 */
@Directive({
	selector: 'img[appImageReveal]',
	exportAs: 'imageReveal',
	host: {
		class: 'image-reveal',
		'[class.image-reveal--pending]': 'pending()',
		'(load)': 'pending.set(false)',
	},
})
export class ImageRevealDirective {
	/** Whether the placeholder is needed. It stays when the image fails. */
	readonly pending = signal(false);

	constructor() {
		const image: HTMLImageElement = inject(ElementRef).nativeElement;
		const destroyRef = inject(DestroyRef);

		afterNextRender(() => {
			const timer = setTimeout(() => {
				const hasImage = image.complete && image.naturalWidth > 0;
				this.pending.set(!hasImage);
			}, PATIENCE_MS);
			destroyRef.onDestroy(() => clearTimeout(timer));
		});
	}
}
