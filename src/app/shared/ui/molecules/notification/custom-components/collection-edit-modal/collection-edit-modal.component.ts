import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	linkedSignal,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { TextAreaComponent } from '@ui/atoms/inputs/text-area/text-area.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';

export interface CollectionEditData {
	title: string;
	description: string;
	isPublic: boolean;
}

@Component({
	selector: 'app-collection-edit-modal',
	imports: [
		FormsModule,
		ButtonComponent,
		TextAreaComponent,
		TextInputComponent,
		SwitchComponent,
	],
	templateUrl: './collection-edit-modal.component.html',
	styleUrl: './collection-edit-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionEditModalComponent {
	initialData = input.required<CollectionEditData>();
	/**
	 * Called with the data on save and with null on cancel. The dialog, and the
	 * text in it, stay until the returned promise settles; when it resolves to a
	 * message, the message is shown and the user can try again.
	 */
	close =
		input.required<
			(data: CollectionEditData | null) => Promise<string | null>
		>();

	title = linkedSignal(() => this.initialData().title);
	description = linkedSignal(() => this.initialData().description);
	isPublic = linkedSignal(() => this.initialData().isPublic);
	pending = signal(false);
	error = signal<string | null>(null);

	isValid = computed(() => this.title().trim().length > 0);

	async save(): Promise<void> {
		if (this.pending() || !this.isValid()) return;

		this.pending.set(true);
		this.error.set(null);
		const error = await this.close()({
			title: this.title().trim(),
			description: this.description().trim(),
			isPublic: this.isPublic(),
		});
		this.pending.set(false);
		this.error.set(error);
	}

	cancel(): void {
		this.close()(null);
	}
}
