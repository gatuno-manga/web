import { dayLabel } from './day-label';

describe('dayLabel', () => {
	it('changes at midnight, not after 24 hours', () => {
		const justAfterMidnight = new Date(2026, 9, 27, 0, 1);

		expect(dayLabel(new Date(2026, 9, 27, 0, 0), justAfterMidnight)).toBe(
			'Hoje',
		);
		expect(dayLabel(new Date(2026, 9, 26, 23, 59), justAfterMidnight)).toBe(
			'Ontem',
		);
		expect(dayLabel(new Date(2026, 9, 25, 23, 59), justAfterMidnight)).toBe(
			'25 de outubro de 2026',
		);
	});

	// Only a time zone with daylight saving can fail here; São Paulo had it
	// until 2019, so the years cover it too.
	it('calls the previous day "Ontem" on days of 23 and 25 hours too', () => {
		const wrong: string[] = [];
		for (let day = 1; day < 366 * 9; day++) {
			const now = new Date(2018, 0, day + 1, 12);
			if (dayLabel(new Date(2018, 0, day, 12), now) !== 'Ontem') {
				wrong.push(now.toString());
			}
		}
		expect(wrong).toEqual([]);
	});
});
