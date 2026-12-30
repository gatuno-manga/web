import {
	ChangeDetectionStrategy,
	Component,
	Signal,
	signal,
} from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

/** A page with steps takes over the Back control after the first one. */
interface AuthPage {
	canGoBack?: Signal<boolean>;
	goBack?(): void;
}

@Component({
	selector: 'app-outlet',
	imports: [RouterLink, RouterOutlet, IconsComponent],
	templateUrl: './outlet.component.html',
	styleUrl: './outlet.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OutletComponent {
	protected readonly page = signal<AuthPage | null>(null);
	protected readonly passwordInUse = signal(false);
	protected readonly year = new Date().getFullYear();

	protected onFocusIn(event: FocusEvent): void {
		this.passwordInUse.set(
			(event.target as Element).matches(
				'input[autocomplete$="-password"]',
			),
		);
	}
}
