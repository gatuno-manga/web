import { formatHeaders, parseHeaders } from './website-headers';

describe('website headers', () => {
	it('keeps the colons of a value, such as those of a URL', () => {
		expect(
			parseHeaders('Referer: https://example.com/\n\n X-Api-Key : key '),
		).toEqual({
			headers: { Referer: 'https://example.com/', 'X-Api-Key': 'key' },
			invalidLine: null,
		});
	});

	it('names the first line that is not a header', () => {
		for (const line of ['no separator', ': no name', 'bad name: value']) {
			expect(parseHeaders(`Referer: x\n${line}`).invalidLine).toBe(line);
		}
	});

	it('gives back the text it read', () => {
		const text = 'Referer: https://example.com/\nX-Api-Key: key';

		expect(formatHeaders(parseHeaders(text).headers)).toBe(text);
		expect(formatHeaders(null)).toBe('');
	});
});
