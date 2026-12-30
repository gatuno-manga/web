import { formatRelativeTime } from './relative-time.utils';

describe('formatRelativeTime', () => {
	const now = new Date('2026-06-15T12:00:00Z');
	const ago = (ms: number) =>
		formatRelativeTime(new Date(now.getTime() - ms), now);
	const HOUR = 3_600_000;

	it('uses the largest whole unit that has elapsed', () => {
		expect(ago(5 * 60_000)).toBe('há 5 min');
		expect(ago(2 * HOUR)).toBe('há 2 h');
		expect(ago(23.9 * HOUR)).toBe('há 23 h');
		expect(ago(49 * HOUR)).toBe('há 2 dias');
	});

	it('says "ontem" only for one day ago', () => {
		expect(ago(25 * HOUR)).toBe('ontem');
	});

	it('does not count dates in the future or a few seconds ago', () => {
		expect(ago(30_000)).toBe('agora');
		expect(ago(-HOUR)).toBe('agora');
	});

	it('shows nothing for an invalid date', () => {
		expect(formatRelativeTime('', now)).toBe('');
	});

	it('should write the unit in full in the long style', () => {
		const fiveHoursAgo = new Date(now.getTime() - 5 * 3_600_000);

		expect(formatRelativeTime(fiveHoursAgo, now, 'long')).toBe(
			'há 5 horas',
		);
	});
});
