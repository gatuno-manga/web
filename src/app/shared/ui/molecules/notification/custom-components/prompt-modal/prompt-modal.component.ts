import {
	AfterViewInit,
	ChangeDetectionStrategy,
	Component,
	input,
	linkedSignal,
	signal,
	viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { TextAreaComponent } from '@ui/atoms/inputs/text-area/text-area.component';

@Component({
	selector: 'app-prompt-modal',
	standalone: true,
	imports: [FormsModule, ButtonComponent, TextAreaComponent, SwitchComponent],
	templateUrl: './prompt-modal.component.html',
	styleUrls: ['./prompt-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PromptModalComponent implements AfterViewInit {
	title = input<string>('');
	message = input<string>('');
	placeholder = input<string>('');
	initialValue = input<string>('', { alias: 'value' });
	showIsPublicToggle = input<boolean>(false);

	fieldLabel = input<string>('');
	maxLength = input<number | null>(null);
	confirmLabel = input<string>('Confirmar');
	pendingLabel = input<string>('Salvando…');

	/**
	 * Called with the text on confirm and with null on cancel. A returned
	 * promise keeps the dialog, and the text in it, until it settles; when it
	 * resolves to a message, the message is shown and the user can try again.
	 */
	close =
		input.required<
			(
				value: string | null,
				isPublic?: boolean,
				// biome-ignore lint/suspicious/noConfusingVoidType: most callers return nothing
			) => void | Promise<string | null>
		>();

	textArea = viewChild(TextAreaComponent);

	inputValue = linkedSignal(() => this.initialValue());
	isPublic = signal<boolean>(false);
	pending = signal<boolean>(false);
	error = signal<string | null>(null);

	ngAfterViewInit(): void {
		setTimeout(() => this.focusText(), 100);
	}

	async confirm(): Promise<void> {
		if (this.pending()) return;

		const result = this.showIsPublicToggle()
			? this.close()(this.inputValue(), this.isPublic())
			: this.close()(this.inputValue());
		if (!result) return;

		this.pending.set(true);
		this.error.set(null);
		const error = await result;
		this.pending.set(false);
		if (error) {
			this.error.set(error);
			this.focusText();
		}
	}

	cancel(): void {
		this.close()(null);
	}

	private focusText(): void {
		this.textArea()?.textareaRef()?.nativeElement.focus();
	}
}
