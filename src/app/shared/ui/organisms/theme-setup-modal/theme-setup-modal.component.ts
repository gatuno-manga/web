import {
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	effect,
	inject,
	viewChild,
} from '@angular/core';
import { ThemeService } from '@core/services/theme/theme.service';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { ThemePickerComponent } from '@ui/molecules/theme-picker/theme-picker.component';

@Component({
	selector: 'app-theme-setup-modal',
	standalone: true,
	imports: [ButtonComponent, ThemePickerComponent],
	templateUrl: './theme-setup-modal.component.html',
	styleUrl: './theme-setup-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemeSetupModalComponent {
	protected themeService = inject(ThemeService);
	private dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

	constructor() {
		effect(() => this.dialog()?.nativeElement.showModal());
	}

	protected finish() {
		this.themeService.hasUserSelectedTheme.set(true);
	}
}
