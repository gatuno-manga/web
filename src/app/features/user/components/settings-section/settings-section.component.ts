import {
	ChangeDetectionStrategy,
	Component,
	inject,
	input,
} from '@angular/core';
import { SettingsPageComponent } from '../settings-page/settings-page.component';

@Component({
	selector: 'app-settings-section',
	template: `
		<div class="heading" [class.hidden]="hideHeading()" [class.large]="large()">
			@if (page?.embedded()) {
				<h3>{{ heading() }}</h3>
			} @else {
				<h2>{{ heading() }}</h2>
			}
			@if (description()) {
				<p>{{ description() }}</p>
			}
		</div>
		<ng-content />
	`,
	styleUrl: './settings-section.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsSectionComponent {
	protected readonly page = inject(SettingsPageComponent, { optional: true });

	heading = input.required<string>();
	description = input<string>();
	hideHeading = input<boolean>(false);
	large = input<boolean>(false);
}
