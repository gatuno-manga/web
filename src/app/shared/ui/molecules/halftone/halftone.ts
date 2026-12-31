import { blurhashPixels } from '@shared/utils/blurhash-pixels';

/** Distance between dots of the same row, in canvas pixels. */
const STEP = 13;

type DrawDot = (x: number, y: number) => void;

/** Rows are half a step apart and shifted, which gives the slanted print grid. */
function forEachDot(
	{ width, height }: HTMLCanvasElement,
	step: number,
	draw: DrawDot,
) {
	let shifted = false;
	for (let y = 0; y < height + step; y += step / 2) {
		for (let x = shifted ? step / 2 : 0; x < width + step; x += step) {
			draw(x, y);
		}
		shifted = !shifted;
	}
}

function fillDot(
	context: CanvasRenderingContext2D,
	x: number,
	y: number,
	radius: number,
) {
	context.beginPath();
	context.arc(x, y, radius, 0, Math.PI * 2);
	context.fill();
}

/** One dot for each pixel of a small picture, larger where it is lighter. */
export function drawDots(
	context: CanvasRenderingContext2D,
	pixels: Uint8ClampedArray,
	columns: number,
	rows: number,
	step: number,
) {
	const total = [0, 0, 0];
	for (let i = 0; i < pixels.length; i++) {
		if (i % 4 < 3) total[i % 4] += pixels[i];
	}
	// Ink of the picture itself, so that it suits light and dark themes.
	const ink = total.map((sum) => (sum / (columns * rows)) * 0.3);
	context.fillStyle = `rgb(${ink.join(' ')})`;
	context.fillRect(0, 0, context.canvas.width, context.canvas.height);

	forEachDot(context.canvas, step, (x, y) => {
		const column = Math.min(columns - 1, Math.round(x / step));
		const row = Math.min(rows - 1, Math.round(y / step));
		const start = (row * columns + column) * 4;
		const [r, g, b] = pixels.subarray(start, start + 3);
		const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
		context.fillStyle = `rgb(${r * 1.15 + 14} ${g * 1.15 + 14} ${b * 1.15 + 14})`;
		// From a point to touching the next one.
		fillDot(context, x, y, step * (0.16 + 0.42 * Math.sqrt(light)));
	});
}

/** Returns false when the hash is not valid. */
export function drawHalftone(
	context: CanvasRenderingContext2D,
	hash: string,
): boolean {
	const columns = Math.ceil(context.canvas.width / STEP) + 1;
	const rows = Math.ceil(context.canvas.height / STEP) + 1;
	try {
		const pixels = blurhashPixels(hash, columns, rows);
		drawDots(context, pixels, columns, rows, STEP);
		return true;
	} catch {
		return false;
	}
}

export function drawPlainDots(
	context: CanvasRenderingContext2D,
	color: string | undefined,
) {
	const { width, height } = context.canvas;
	context.clearRect(0, 0, width, height);
	if (!color) return;

	// Only a veil: the colour itself is already the background of the cover.
	context.fillStyle = 'rgb(255 255 255 / 0.14)';
	forEachDot(context.canvas, STEP, (x, y) =>
		fillDot(context, x, y, STEP * 0.3),
	);
}
