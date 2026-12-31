import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { WorkState } from '@models/dashboard.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

const LOOKS: Record<WorkState, { icon: string; label: string }> = {
	active: { icon: 'loader', label: 'Processando' },
	waiting: { icon: 'clock', label: 'Na fila' },
	delayed: { icon: 'calendar', label: 'Agendado' },
	completed: { icon: 'check-circle', label: 'Concluído' },
	failed: { icon: 'x-circle', label: 'Falhou' },
};

/** The work done on one book, with the detail as content. */
@Component({
	selector: 'app-work-row',
	imports: [IconsComponent, RouterLink],
	template: `
		<app-icons [name]="look().icon" size="20px" />
		<div class="text">
			@if (bookId(); as id) {
				<a class="title" [routerLink]="['/books', id]">{{ name() }}</a>
			} @else {
				<span class="title">{{ name() }}</span>
			}
			<p class="detail"><ng-content /></p>
		</div>
		<span class="status">{{ look().label }}</span>
	`,
	styleUrl: './work-row.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[class]': 'state()' },
})
export class WorkRowComponent {
	state = input.required<WorkState>();
	bookTitle = input.required<string | null>();
	bookId = input<string | null>(null);

	protected readonly look = computed(() => LOOKS[this.state()]);
	protected readonly name = computed(
		() => this.bookTitle() ?? 'Título indisponível',
	);
}
