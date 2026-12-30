const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * DAY],
	['month', 30 * DAY],
	['day', DAY],
	['hour', HOUR],
	['minute', MINUTE],
];

const formatter = new Intl.RelativeTimeFormat('pt-BR', { style: 'short' });

export function formatRelativeTime(date: string | Date, now = new Date()) {
	const elapsed = now.getTime() - new Date(date).getTime();
	if (Number.isNaN(elapsed)) return '';

	for (const [unit, duration] of UNITS) {
		if (elapsed >= duration) {
			const amount = Math.floor(elapsed / duration);
			if (unit === 'day' && amount === 1) return 'ontem';
			return formatter.format(-amount, unit).replace(/\.$/, '');
		}
	}
	return 'agora';
}
