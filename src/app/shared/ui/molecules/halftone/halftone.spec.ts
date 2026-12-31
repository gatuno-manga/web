import { encode } from 'blurhash';
import { drawHalftone, drawPlainDots } from './halftone';

describe('halftone', () => {
	const SIZE = 104;
	let context: CanvasRenderingContext2D;

	/** White on the left half and black on the right one. */
	const halfWhite = () => {
		const pixels = new Uint8ClampedArray(16 * 16 * 4);
		for (let i = 0; i < 16 * 16; i++) {
			const value = i % 16 < 8 ? 255 : 0;
			pixels.set([value, value, value, 255], i * 4);
		}
		return encode(pixels, 16, 16, 4, 1);
	};
	/** Average light, from 0 to 255, of a column of the canvas. */
	const light = (x: number, width: number) => {
		const { data } = context.getImageData(x, 0, width, SIZE);
		let total = 0;
		for (let i = 0; i < data.length; i += 4) total += data[i];
		return total / (data.length / 4);
	};

	beforeEach(() => {
		const canvas = document.createElement('canvas');
		canvas.width = SIZE;
		canvas.height = SIZE;
		context = canvas.getContext('2d') as CanvasRenderingContext2D;
	});

	it('keeps the light and dark areas of the cover', () => {
		expect(drawHalftone(context, halfWhite())).toBeTrue();

		expect(light(0, 26)).toBeGreaterThan(light(78, 26) + 80);
	});

	it('leaves room for another placeholder when the hash is broken', () => {
		expect(drawHalftone(context, 'quebrado')).toBeFalse();
	});

	it('draws nothing without a hash and without a colour', () => {
		drawPlainDots(context, undefined);

		const { data } = context.getImageData(0, 0, SIZE, SIZE);
		expect(data.every((value) => value === 0)).toBeTrue();
	});
});
