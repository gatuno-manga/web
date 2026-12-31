import { TimeAgoPipe } from './time-ago-pipe';

describe('TimeAgoPipe', () => {
	const now = new Date(2026, 0, 1, 12).getTime();
	const ago = (minutes: number) =>
		new TimeAgoPipe().transform(now - minutes * 60_000, now);

	it('says how long ago something happened', () => {
		expect(ago(0.5)).toBe('Agora mesmo');
		expect(ago(1)).toBe('Há 1 minuto');
		expect(ago(59)).toBe('Há 59 minutos');
		expect(ago(60)).toBe('Há 1 hora');
		expect(ago(180)).toBe('Há 3 horas');
	});

	it('does not show a time in the future when the clocks disagree', () => {
		expect(ago(-2)).toBe('Agora mesmo');
	});
});
