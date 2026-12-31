import type { Mock } from 'vitest';
import { ReadingPosition } from './reading-position';

describe('ReadingPosition', () => {
	const frame = window.frameElement as HTMLElement;
	const wait = () => new Promise((resolve) => setTimeout(resolve, 100));
	const bottom = () =>
		document.documentElement.scrollHeight - window.innerHeight;
	let host: HTMLElement;
	let position: ReadingPosition;
	let readerMove: Mock;

	const resizeWindow = (height: number) => {
		frame.style.height = `${height}px`;
		return window.innerHeight;
	};

	beforeEach(async () => {
		resizeWindow(500);
		host = document.createElement('div');
		host.style.height = '3000px';
		document.body.append(host);
		readerMove = vi.fn().mockName('readerMove');
		position = new ReadingPosition(
			host,
			() => [host],
			undefined,
			undefined,
			readerMove,
		);
		window.scrollTo(0, bottom());
		position.jumped();
		await wait();
		expect(readerMove).not.toHaveBeenCalled();
	});

	afterEach(() => {
		position.destroy();
		host.remove();
		frame.style.height = '';
		window.scrollTo(0, 0);
	});

	it('should not take for the reader the browser, when a taller window has less to scroll', async () => {
		const before = window.scrollY;
		resizeWindow(700);
		await wait();
		expect(window.scrollY).toBeLessThan(before);
		expect(readerMove).not.toHaveBeenCalled();
	});

	it('should not take for the reader a scroll that comes with a change around the text', async () => {
		const after = document.createElement('div');
		after.style.height = '300px';
		document.body.append(after);
		window.scrollTo(0, bottom());
		await wait();
		after.remove();
		expect(readerMove).not.toHaveBeenCalled();
	});

	it('should notice a scroll from the very bottom', async () => {
		window.scrollBy(0, -5);
		await wait();
		expect(readerMove).toHaveBeenCalled();
	});

	it('should notice a scroll that also shows or hides the address bar', async () => {
		resizeWindow(440);
		window.scrollBy(0, -100);
		await wait();
		expect(readerMove).toHaveBeenCalledTimes(1);

		window.scrollBy(0, -300);
		await wait();
		readerMove.mockClear();
		resizeWindow(500);
		window.scrollBy(0, 100);
		await wait();
		expect(readerMove).toHaveBeenCalledTimes(1);
	});
});
