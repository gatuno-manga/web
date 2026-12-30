const DAY = 86_400_000;

const formatter = new Intl.DateTimeFormat('pt-BR', {
	day: 'numeric',
	month: 'long',
	year: 'numeric',
});

export function dayLabel(date: Date, now: Date): string {
	const daysAgo = calendarDay(now) - calendarDay(date);
	if (daysAgo === 0) return 'Hoje';
	if (daysAgo === 1) return 'Ontem';
	return formatter.format(date);
}

/** Counted in UTC, where every day has 24 hours; local ones can have 23 or 25. */
function calendarDay(date: Date): number {
	return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
}
