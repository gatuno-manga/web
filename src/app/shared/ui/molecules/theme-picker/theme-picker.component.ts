import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { THEMES, ThemeService } from '@core/services/theme/theme.service';

@Component({
	selector: 'app-theme-picker',
	templateUrl: './theme-picker.component.html',
	styleUrl: './theme-picker.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemePickerComponent {
	protected readonly themeService = inject(ThemeService);
	protected readonly themes = THEMES;
}
