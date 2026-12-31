import { UploadPainter } from './upload-painter';

describe('UploadPainter', () => {
	const SIZE = 160;
	let canvas: HTMLCanvasElement;
	let image: HTMLImageElement;

	/** How far the drawing is from the picture, on average, from 0 to 255. */
	const error = () => {
		const read = (source: CanvasImageSource) => {
			const copy = document.createElement('canvas');
			copy.width = copy.height = SIZE;
			const context = copy.getContext('2d') as CanvasRenderingContext2D;
			context.drawImage(source, 0, 0, SIZE, SIZE);
			return context.getImageData(0, 0, SIZE, SIZE).data;
		};
		const drawn = read(canvas);
		const real = read(image);
		return (
			drawn.reduce((sum, v, i) => sum + Math.abs(v - real[i]), 0) /
			drawn.length
		);
	};

	beforeAll(async () => {
		const source = document.createElement('canvas');
		source.width = source.height = SIZE;
		const context = source.getContext('2d') as CanvasRenderingContext2D;
		context.fillStyle = '#204060';
		context.fillRect(0, 0, SIZE, SIZE);
		context.fillStyle = '#f0c080';
		context.arc(70, 60, 45, 0, 7);
		context.fill();
		image = new Image();
		image.src = source.toDataURL();
		await image.decode();
	});

	it('gets closer to the picture as the upload goes on, and ends as it', () => {
		canvas = document.createElement('canvas');
		canvas.width = canvas.height = SIZE;
		const painter = UploadPainter.create(canvas, image);

		const errors = [0, 0.5, 1].map((progress) => {
			painter?.draw(progress);
			return error();
		});

		expect(errors[0]).toBeGreaterThan(errors[1]);
		expect(errors[1]).toBeGreaterThan(errors[2]);
		expect(errors[2]).toBeLessThan(1);
	});
});
