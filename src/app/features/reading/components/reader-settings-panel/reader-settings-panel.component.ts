import { A11yModule } from '@angular/cdk/a11y';
import {
	ChangeDetectionStrategy,
	Component,
	input,
	output,
} from '@angular/core';
import { ReaderSettingsFormComponent } from '@features/reading/components/readers';
import { ContentType } from '@models/book.models';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';

const SWIPE_TO_CLOSE = 60;

@Component({
	selector: 'app-reader-settings-panel',
	standalone: true,
	imports: [A11yModule, IconButtonComponent, ReaderSettingsFormComponent],
	templateUrl: './reader-settings-panel.component.html',
	styleUrl: './reader-settings-panel.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(keydown.escape)': 'onEscape($event)' },
})
export class ReaderSettingsPanelComponent {
	contentType = input<ContentType>('image');
	closed = output<void>();

	private touchStartY = 0;

	onEscape(event: Event): void {
		// The first Escape belongs to an open select.
		const target = event.target as HTMLElement;
		if (target.closest('[aria-expanded="true"]')) return;
		this.closed.emit();
	}

	onTouchStart(event: TouchEvent): void {
		this.touchStartY = event.touches[0].clientY;
	}

	onTouchEnd(event: TouchEvent): void {
		const distance = event.changedTouches[0].clientY - this.touchStartY;
		if (distance > SWIPE_TO_CLOSE) this.closed.emit();
	}
}
