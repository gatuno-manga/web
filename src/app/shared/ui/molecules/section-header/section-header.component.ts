import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

@Component({
	selector: 'app-section-header',
	imports: [RouterLink],
	templateUrl: './section-header.component.html',
	styleUrl: './section-header.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionHeaderComponent {
	title = input.required<string>();
	link = input<string>();
	queryParams = input<Params>();
}
