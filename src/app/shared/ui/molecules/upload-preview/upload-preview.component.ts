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
import { UploadPainter } from './upload-painter';

const MAX_WIDTH = 480;
/** A progress that jumps is caught up with, at this share of it each second. */
const SPEED = 1.6;

/**
 * Covers the picture being sent and rebuilds it as the upload goes on: large
 * dots at first, then squares that get smaller. Only for local files, whose
 * pixels can be read. With animations reduced the picture is left as it is.
 */
@Component({
	selector: 'app-upload-preview',
	template: '<canvas #canvas aria-hidden="true"></canvas>',
	styles: `
		:host {
			position: absolute;
			inset: 0;
		}

		canvas {
			display: block;
			width: 100%;
			height: 100%;
		}
	`,
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UploadPreviewComponent {
	src = input.required<string>();
	/** From 0 to 1. */
	progress = input(0);

	private readonly motion = inject(MotionService);
	private canvas =
		viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

	constructor() {
		const host: HTMLElement = inject(ElementRef).nativeElement;
		let shown = 0;
		let painter: Promise<UploadPainter | null> | undefined;
		let paintedSrc: string | undefined;

		afterRenderEffect((onCleanup) => {
			const canvas = this.canvas().nativeElement;
			const src = this.src();
			const target = this.progress();
			if (this.motion.reduced()) return;

			if (src !== paintedSrc) {
				paintedSrc = src;
				shown = 0;
				painter = prepare(canvas, host, src, () => src === paintedSrc);
			}

			let frame = 0;
			let cancelled = false;
			void painter?.then((ready) => {
				if (!ready || cancelled) return;
				let last = performance.now();
				const next = (now: number) => {
					const step = (Math.max(0, now - last) / 1000) * SPEED;
					last = now;
					shown = Math.min(target, shown + step);
					ready.draw(shown);
					if (shown < target) frame = requestAnimationFrame(next);
				};
				frame = requestAnimationFrame(next);
			});
			onCleanup(() => {
				cancelled = true;
				cancelAnimationFrame(frame);
			});
		});
	}
}

async function prepare(
	canvas: HTMLCanvasElement,
	host: HTMLElement,
	src: string,
	isCurrent: () => boolean,
): Promise<UploadPainter | null> {
	const image = new Image();
	image.src = src;
	try {
		await image.decode();
	} catch {
		return null;
	}
	if (!isCurrent()) return null;
	const { width, height } = host.getBoundingClientRect();
	if (!width || !height) return null;
	const density = Math.min(window.devicePixelRatio, MAX_WIDTH / width);
	canvas.width = Math.round(width * density);
	canvas.height = Math.round(height * density);
	return UploadPainter.create(canvas, image);
}
