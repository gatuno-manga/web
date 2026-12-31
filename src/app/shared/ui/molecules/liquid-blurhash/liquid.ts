import { blurhashPixels } from '@shared/utils/blurhash-pixels';

/** Side of the colour grid that is moved; the browser smooths it when scaling. */
const FIELD_WIDTH = 48;
const MAX_FIELD_HEIGHT = 96;
/** A blurhash has at most 9 waves in each direction. */
const COLORS = 9;
const STRIP = 4;

const clamp = (value: number, max = 1) => Math.min(max, Math.max(0, value));
const smooth = (value: number) => value * value * (3 - 2 * value);

interface Layer {
	context: CanvasRenderingContext2D;
	data: ImageData;
}

function createLayer(width: number, height: number): Layer | null {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	return context && { context, data: context.createImageData(width, height) };
}

/**
 * Draws a blurhash that flows, and an image that takes shape inside of it.
 * There is no blur filter: the few colours are moved in a tiny grid.
 */
export class LiquidPainter {
	private constructor(
		private readonly output: CanvasRenderingContext2D,
		private readonly colors: Uint8ClampedArray,
		private readonly field: Layer,
		private readonly mask: Layer,
		private readonly picture: CanvasRenderingContext2D,
	) {}

	/** Returns null when the hash is not valid or there is no canvas. */
	static create(canvas: HTMLCanvasElement, hash: string) {
		const { width, height } = canvas;
		const fieldHeight = Math.min(
			MAX_FIELD_HEIGHT,
			Math.max(2, Math.round((FIELD_WIDTH * height) / width)),
		);
		const output = canvas.getContext('2d');
		const field = createLayer(FIELD_WIDTH, fieldHeight);
		const mask = createLayer(FIELD_WIDTH, fieldHeight);
		const pictureCanvas = document.createElement('canvas');
		pictureCanvas.width = width;
		pictureCanvas.height = height;
		const picture = pictureCanvas.getContext('2d');
		if (!output || !field || !mask || !picture) return null;

		try {
			const colors = blurhashPixels(hash, COLORS, COLORS);
			return new LiquidPainter(output, colors, field, mask, picture);
		} catch {
			return null;
		}
	}

	/**
	 * @param time seconds since the start
	 * @param strength of the movement; 0 draws the plain blurhash
	 * @param progress of the image, from 0 to 1
	 */
	draw(
		time: number,
		strength: number,
		image?: HTMLImageElement,
		progress = 0,
	) {
		this.moveColors(time, strength, progress);
		const { width, height } = this.output.canvas;
		this.field.context.putImageData(this.field.data, 0, 0);
		this.output.imageSmoothingQuality = 'high';
		this.output.drawImage(this.field.context.canvas, 0, 0, width, height);
		if (image && progress > 0) this.drawImage(image, time, progress);
	}

	private moveColors(time: number, strength: number, progress: number) {
		const { width, height, data } = this.field.data;
		const mask = this.mask.data.data;
		for (let y = 0, i = 0; y < height; y++) {
			const v = y / (height - 1);
			for (let x = 0; x < width; x++, i += 4) {
				const u = x / (width - 1);
				const a =
					Math.sin(v * 5 + time * 1.2) +
					0.7 * Math.sin(u * 6 - time * 1.6 + v * 3);
				const b =
					Math.sin(u * 5.5 - time) +
					0.7 * Math.sin(v * 7 + time * 1.4 + u * 2);
				const wave = Math.sin(a * 1.9 + b * 1.5 + time * 0.8);
				const shine = strength * 20 * Math.max(0, wave) ** 3;
				this.sample(
					u + a * 0.11 * strength,
					v + b * 0.1 * strength,
					data,
					i,
					shine,
				);
				if (progress > 0) {
					const order = 0.5 + 0.17 * a + 0.13 * b;
					mask[i + 3] =
						255 * clamp((progress * 1.7 - 0.2 - order) / 0.22);
				}
			}
		}
	}

	/** Colour between the four nearest ones, at a point from 0 to 1. */
	private sample(
		u: number,
		v: number,
		target: Uint8ClampedArray,
		offset: number,
		shine: number,
	) {
		const x = clamp(u, 0.9999) * (COLORS - 1);
		const y = clamp(v, 0.9999) * (COLORS - 1);
		const column = Math.floor(x);
		const row = Math.floor(y);
		const fx = smooth(x - column);
		const fy = smooth(y - row);
		const top = (row * COLORS + column) * 4;
		const bottom = top + COLORS * 4;
		const c = this.colors;
		for (let i = 0; i < 3; i++) {
			const above = c[top + i] * (1 - fx) + c[top + 4 + i] * fx;
			const below = c[bottom + i] * (1 - fx) + c[bottom + 4 + i] * fx;
			target[offset + i] = above * (1 - fy) + below * fy + shine;
		}
		target[offset + 3] = 255;
	}

	private drawImage(image: HTMLImageElement, time: number, progress: number) {
		const { width, height } = this.output.canvas;
		const picture = this.picture;
		// The part of the image that `object-fit: cover` shows.
		const scale = Math.max(
			width / image.naturalWidth,
			height / image.naturalHeight,
		);
		const left = (image.naturalWidth - width / scale) / 2;
		const top = (image.naturalHeight - height / scale) / 2;
		const swing = (1 - progress) ** 2 * width * 0.065;

		picture.globalCompositeOperation = 'source-over';
		picture.clearRect(0, 0, width, height);
		for (let y = 0; y < height; y += STRIP) {
			const wave = Math.sin((y / height) * 11 + time * 3) * swing;
			picture.drawImage(
				image,
				left,
				top + y / scale,
				width / scale,
				STRIP / scale,
				wave,
				y,
				width,
				STRIP,
			);
		}
		this.mask.context.putImageData(this.mask.data, 0, 0);
		picture.globalCompositeOperation = 'destination-in';
		picture.drawImage(this.mask.context.canvas, 0, 0, width, height);
		this.output.drawImage(picture.canvas, 0, 0);
	}
}
