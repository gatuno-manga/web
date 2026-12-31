import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
	name: 'timeAgo',
	standalone: true,
})
export class TimeAgoPipe implements PipeTransform {
	/** `now` is an argument because the text has to follow the clock of the page. */
	transform(timestamp: number, now: number): string {
		const minutes = Math.floor((now - timestamp) / 60_000);
		if (minutes < 1) return 'Agora mesmo';
		if (minutes < 60)
			return `Há ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;

		const hours = Math.floor(minutes / 60);
		return `Há ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
	}
}
