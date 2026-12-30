import { countWords, readingMinutes } from './reading-time';

describe('reading time', () => {
	it('should count words, not markup', () => {
		expect(countWords('## O *portão*\n\n<p class="a b">da neve</p>')).toBe(
			4,
		);
		expect(countWords('')).toBe(0);
	});

	it('should never promise less than a minute', () => {
		expect(readingMinutes(10)).toBe(1);
		expect(readingMinutes(1000)).toBe(5);
	});
});
