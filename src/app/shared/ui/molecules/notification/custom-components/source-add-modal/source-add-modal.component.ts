import {
	ChangeDetectionStrategy,
	Component,
	input,
	linkedSignal,
	signal,
} from '@angular/core';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SourceListComponent } from '../source-list/source-list.component';

export interface SourceAddSaveEvent {
	urls: string[];
}

@Component({
	selector: 'app-source-add-modal',
	imports: [ButtonComponent, SourceListComponent],
	templateUrl: './source-add-modal.component.html',
	styleUrl: './source-add-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SourceAddModalComponent {
	existingUrls = input<string[]>([]);
	/** The dialog waits for the returned promise, and stays open if nobody closes it. */
	close =
		input.required<(result: SourceAddSaveEvent | null) => Promise<void>>();

	urls = linkedSignal(() => this.existingUrls());
	isSaving = signal(false);

	async onSave(): Promise<void> {
		this.isSaving.set(true);
		await this.close()({ urls: this.urls() });
		this.isSaving.set(false);
	}

	onCancel(): void {
		if (!this.isSaving()) this.close()(null);
	}
}
