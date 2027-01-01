import { queuePaint } from './paint-queue';

describe('queuePaint', () => {
	let now: number;
	let frames: FrameRequestCallback[];
	const nextFrame = () => frames.shift()?.(now);

	beforeEach(() => {
		now = 0;
		frames = [];
		vi.spyOn(performance, 'now').mockImplementation(() => now);
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
			(callback) => frames.push(callback),
		);
	});

	afterEach(() => {
		while (frames.length > 0) nextFrame();
		vi.restoreAllMocks();
	});

	it('spreads slow paints over the frames, so that the page never freezes', () => {
		const painted: number[] = [];
		for (const id of [1, 2, 3]) {
			queuePaint(() => {
				painted.push(id);
				now += 5;
			});
		}

		expect(painted).toEqual([]);
		nextFrame();
		expect(painted).toEqual([1]);
		nextFrame();
		nextFrame();
		expect(painted).toEqual([1, 2, 3]);
		expect(frames.length).toBe(0);
	});

	it('paints together what fits in a frame', () => {
		const paint = vi.fn(() => {
			now += 1;
		});
		for (let i = 0; i < 4; i++) queuePaint(() => paint());

		nextFrame();

		expect(paint).toHaveBeenCalledTimes(4);
	});

	it('does not paint for a cover that arrived while waiting', () => {
		const paint = vi.fn();

		queuePaint(paint)();
		nextFrame();

		expect(paint).not.toHaveBeenCalled();
	});
});
