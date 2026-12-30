import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

@Component({
	selector: 'app-settings-row',
	imports: [IconsComponent],
	template: `
		@if (icon(); as icon) {
			<span class="icon"><app-icons [name]="icon" size="20px" /></span>
		}
		<div class="text">
			<p class="label">{{ label() }}</p>
			@if (description()) {
				<p class="description">{{ description() }}</p>
			}
		</div>
		<ng-content />
	`,
	styleUrl: './settings-row.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[class.disabled]': 'disabled()' },
})
export class SettingsRowComponent {
	label = input.required<string>();
	description = input<string>();
	icon = input<string>();
	disabled = input<boolean>(false);
}
