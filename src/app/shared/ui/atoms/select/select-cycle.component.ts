import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SelectItem } from './select.type';

@Component({
	selector: 'app-select-cycle',
	imports: [IconsComponent],
	templateUrl: './select-cycle.component.html',
	styleUrl: './select-cycle.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectCycleComponent {
	items = input.required<SelectItem[]>();
	select = input<number>(0);
	disabled = input<boolean>(false);
	/** Accessible name of the group. */
	label = input.required<string>();
}
