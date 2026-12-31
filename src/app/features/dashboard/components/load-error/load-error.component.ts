import {
	ChangeDetectionStrategy,
	Component,
	input,
	output,
} from '@angular/core';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

@Component({
	selector: 'app-load-error',
	imports: [IconsComponent],
	template: `
		<div class="notice notice--error" role="alert">
			<app-icons name="alert-circle" size="18px" />
			<p>{{ message() }}</p>
			<button type="button" class="action" (click)="retry.emit()">
				Tentar de novo
			</button>
		</div>
	`,
	styleUrl: './load-error.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadErrorComponent {
	message = input.required<string>();
	retry = output<void>();
}
