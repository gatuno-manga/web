import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	inject,
	input,
	viewChild,
} from '@angular/core';
import { MotionService } from '@core/services/theme/motion.service';
import { BlurhashComponent } from '../blurhash/blurhash.component';
import { drawHalftone, drawPlainDots } from './halftone';
import { queuePaint } from './paint-queue';

/** Pixels of the canvas for each CSS pixel of the largest card. */
const WIDTH = 248;
const HEIGHT = 372;

/**
 * The blurhash of a cover as printed dots, for lists. It is drawn once, when
 * it gets close to the screen, and never moves. With animations reduced it is
 * the plain blurhash.
 */
@Component({
	selector: 'app-halftone',
	imports: [BlurhashComponent],
	template: `
		@if (motion.reduced() && hash()) {
			<app-blurhash [hash]="hash()" [width]="2" [height]="3" />
		} @else {
			<canvas
				#canvas
				width="${WIDTH}"
				height="${HEIGHT}"
				aria-hidden="true"
			></canvas>
		}
	`,
	styles: `
		:host,
		canvas {
			display: block;
			width: 100%;
			height: 100%;
		}
	`,
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HalftoneComponent {
	hash = input<string>();
	/** Used without a hash, as dots of a single size. */
	color = input<string>();

	protected readonly motion = inject(MotionService);
	private canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

	constructor() {
		const host: HTMLElement = inject(ElementRef).nativeElement;

		afterRenderEffect((onCleanup) => {
			const hash = this.hash();
			const color = this.color();
			const context = this.canvas()?.nativeElement.getContext('2d');
			if (!context) return;

			let cancelPaint: (() => void) | undefined;
			const observer = new IntersectionObserver(
				([entry]) => {
					if (!entry.isIntersecting) return;
					observer.disconnect();
					cancelPaint = queuePaint(() => {
						if (!hash || !drawHalftone(context, hash)) {
							drawPlainDots(context, color);
						}
					});
				},
				{ rootMargin: '200px' },
			);
			observer.observe(host);
			onCleanup(() => {
				observer.disconnect();
				cancelPaint?.();
			});
		});
	}
}
