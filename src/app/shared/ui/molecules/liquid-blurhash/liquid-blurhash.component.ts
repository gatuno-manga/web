import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	inject,
	input,
	output,
	untracked,
	viewChild,
} from '@angular/core';
import { LiquidPainter } from './liquid';

const MAX_WIDTH = 480;
/** An image that arrives sooner, as one from the cache, is not worth the show. */
const PATIENCE_MS = 150;
/** The blurhash starts still, and takes this long to flow at full strength. */
const START_MS = 800;
const REVEAL_MS = 700;
/** While waiting, half of the frames are enough for a slow movement. */
const WAITING_FRAME_MS = 30;

/**
 * A blurhash that flows while an image loads, and turns into it. It draws on
 * every frame, so there must be only one on the screen: lists use `app-halftone`.
 */
@Component({
	selector: 'app-liquid-blurhash',
	template: '<canvas #canvas aria-hidden="true"></canvas>',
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
export class LiquidBlurhashComponent {
	hash = input.required<string>();
	/** The image, once it has loaded. */
	image = input<HTMLImageElement>();
	/** Stops the movement, when the image is not coming. */
	still = input(false);

	/** The image is fully drawn, or there is nothing to wait for. */
	revealed = output<void>();

	private canvas =
		viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

	constructor() {
		const host: HTMLElement = inject(ElementRef).nativeElement;

		afterRenderEffect((onCleanup) => {
			const canvas = this.canvas().nativeElement;
			const hash = this.hash();
			const still = this.still();
			const { width, height } = host.getBoundingClientRect();
			let painter: LiquidPainter | null = null;
			if (width && height) {
				const density = Math.min(
					window.devicePixelRatio,
					MAX_WIDTH / width,
				);
				canvas.width = Math.round(width * density);
				canvas.height = Math.round(height * density);
				painter = LiquidPainter.create(canvas, hash);
				painter?.draw(0, 0);
			}
			if (still) return;

			onCleanup(this.play(painter));
		});
	}

	private play(painter: LiquidPainter | null): () => void {
		const start = performance.now();
		let drawnAt = start;
		let revealStart: number | undefined;
		let frame = 0;

		const next = (now: number) => {
			const image = untracked(this.image);
			const elapsed = Math.max(0, now - start);
			if (image && (!painter || elapsed < PATIENCE_MS)) {
				this.revealed.emit();
				return;
			}
			if (image) revealStart ??= now;

			const progress =
				revealStart === undefined
					? 0
					: Math.min(1, (now - revealStart) / REVEAL_MS);
			if (progress > 0 || now - drawnAt >= WAITING_FRAME_MS) {
				drawnAt = now;
				painter?.draw(
					elapsed / 1000,
					Math.min(1, elapsed / START_MS),
					image,
					1 - (1 - progress) ** 2,
				);
			}
			if (progress === 1) this.revealed.emit();
			else frame = requestAnimationFrame(next);
		};
		frame = requestAnimationFrame(next);
		return () => cancelAnimationFrame(frame);
	}
}
