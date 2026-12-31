import { drawDots } from '../halftone/halftone';

/** Cells across the picture in each step, from the coarsest to the finest. */
const STEPS = [
	{ cells: 18, dots: true },
	{ cells: 26, dots: true },
	{ cells: 40, dots: true },
	{ cells: 30, dots: false },
	{ cells: 48, dots: false },
	{ cells: 80, dots: false },
	{ cells: 160, dots: false },
];

function createCanvas(width: number, height: number) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

/** Draws a picture that gets sharper, one step sweeping down over the other. */
export class UploadPainter {
	private readonly drawn = new Map<number, HTMLCanvasElement>();

	private constructor(
		private readonly context: CanvasRenderingContext2D,
		/** The picture as it is cropped on the screen. */
		private readonly picture: HTMLCanvasElement,
	) {}

	static create(canvas: HTMLCanvasElement, image: HTMLImageElement) {
		const { width, height } = canvas;
		const context = canvas.getContext('2d');
		const picture = createCanvas(width, height);
		const pictureContext = picture.getContext('2d');
		if (!context || !pictureContext) return null;

		const scale = Math.max(
			width / image.naturalWidth,
			height / image.naturalHeight,
		);
		const drawnWidth = image.naturalWidth * scale;
		const drawnHeight = image.naturalHeight * scale;
		pictureContext.imageSmoothingQuality = 'high';
		pictureContext.drawImage(
			image,
			(width - drawnWidth) / 2,
			(height - drawnHeight) / 2,
			drawnWidth,
			drawnHeight,
		);
		return new UploadPainter(context, picture);
	}

	/** @param progress from 0 to 1 */
	draw(progress: number) {
		const { width, height } = this.context.canvas;
		const position = Math.min(1, Math.max(0, progress)) * STEPS.length;
		const step = Math.min(STEPS.length - 1, Math.floor(position));
		const sweep = Math.round((position - step) * height);

		this.context.drawImage(this.stepAt(step), 0, 0);
		if (sweep <= 0) return;
		const next =
			step + 1 < STEPS.length ? this.stepAt(step + 1) : this.picture;
		this.context.drawImage(next, 0, 0, width, sweep, 0, 0, width, sweep);
		if (sweep >= height) return;
		this.context.fillStyle = 'rgb(255 255 255 / 0.6)';
		this.context.fillRect(0, sweep, width, 2);
	}

	private stepAt(index: number): HTMLCanvasElement {
		const saved = this.drawn.get(index);
		if (saved) return saved;

		const { width, height } = this.picture;
		const { cells, dots } = STEPS[index];
		const size = width / cells;
		const columns = cells + 1;
		const rows = Math.ceil(height / size) + 1;
		const small = createCanvas(columns, rows);
		const canvas = createCanvas(width, height);
		const smallContext = small.getContext('2d', {
			willReadFrequently: true,
		});
		const context = canvas.getContext('2d');
		if (smallContext && context) {
			smallContext.imageSmoothingQuality = 'high';
			smallContext.drawImage(
				this.picture,
				0,
				0,
				width / size,
				height / size,
			);
			if (dots) {
				const { data } = smallContext.getImageData(0, 0, columns, rows);
				drawDots(context, data, columns, rows, size);
			} else {
				context.imageSmoothingEnabled = false;
				context.drawImage(small, 0, 0, columns * size, rows * size);
			}
		}
		this.drawn.set(index, canvas);
		return canvas;
	}
}
