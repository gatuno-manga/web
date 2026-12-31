import { blurhashPixels } from '@shared/utils/blurhash-pixels';

/** Distance between dots of the same row, in canvas pixels. */
const STEP = 13;

type DrawDot = (x: number, y: number) => void;

/** Rows are half a step apart and shifted, which gives the slanted print grid. */
function forEachDot(width: number, height: number, draw: DrawDot) {
	let shifted = false;
	for (let y = 0; y < height + STEP; y += STEP / 2) {
		for (let x = shifted ? STEP / 2 : 0; x < width + STEP; x += STEP) {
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

/** Returns false when the hash is not valid. */
export function drawHalftone(
	context: CanvasRenderingContext2D,
	hash: string,
): boolean {
	const { width, height } = context.canvas;
	const columns = Math.ceil(width / STEP) + 1;
	const rows = Math.ceil(height / STEP) + 1;
	let pixels: Uint8ClampedArray;
	try {
		pixels = blurhashPixels(hash, columns, rows);
	} catch {
		return false;
	}

	const total = [0, 0, 0];
	for (let i = 0; i < pixels.length; i++) {
		if (i % 4 < 3) total[i % 4] += pixels[i];
	}
	// Ink of the cover itself, so that it suits light and dark themes.
	const ink = total.map((sum) => (sum / (columns * rows)) * 0.3);
	context.fillStyle = `rgb(${ink.join(' ')})`;
	context.fillRect(0, 0, width, height);

	forEachDot(width, height, (x, y) => {
		const column = Math.min(columns - 1, Math.round(x / STEP));
		const row = Math.min(rows - 1, Math.round(y / STEP));
		const [r, g, b] = pixels.subarray((row * columns + column) * 4);
		const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
		context.fillStyle = `rgb(${r * 1.15 + 14} ${g * 1.15 + 14} ${b * 1.15 + 14})`;
		// The area of the dot follows the light, from a point to touching the next.
		fillDot(context, x, y, STEP * (0.16 + 0.42 * Math.sqrt(light)));
	});
	return true;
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
	forEachDot(width, height, (x, y) => fillDot(context, x, y, STEP * 0.3));
}
