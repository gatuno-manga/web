import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	viewChild,
} from '@angular/core';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { TextAreaComponent } from '@ui/atoms/inputs/text-area/text-area.component';

@Component({
	selector: 'app-comment-editor',
	imports: [ButtonComponent, TextAreaComponent],
	templateUrl: './comment-editor.component.html',
	styleUrl: './comment-editor.component.scss',
	host: { '[class.collapsed]': 'collapsed()' },
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommentEditorComponent {
	/** Same limit as the API. */
	readonly maxLength = 2000;

	fieldId = input.required<string>();
	label = input.required<string>();
	placeholder = input<string>('');
	submitLabel = input.required<string>();
	draft = input.required<string>();
	cancelable = input<boolean>(false);
	collapsed = input<boolean>(false);
	pending = input<boolean>(false);
	error = input<string | null>(null);

	draftChange = output<string>();
	opened = output<void>();
	submitted = output<void>();
	cancelled = output<void>();

	private field = viewChild.required<TextAreaComponent>('field');

	protected nearLimit = computed(
		() => this.draft().length > this.maxLength * 0.9,
	);

	protected wrap(marker: string, placeholder: string): void {
		this.insert(`${marker}${this.selection() || placeholder}${marker}`);
	}

	protected insertLink(): void {
		const url = window.prompt('Cole a URL do link')?.trim();
		if (!url) return;
		const label =
			window
				.prompt('Texto do link (opcional)', this.selection())
				?.trim() ||
			this.selection() ||
			'link';
		this.insert(`[${label}](${url})`);
	}

	protected insertImage(): void {
		const url = window.prompt('Cole a URL da imagem')?.trim();
		if (!url) return;
		const description =
			window
				.prompt('Descrição da imagem (opcional)', this.selection())
				?.trim() ||
			this.selection() ||
			'imagem';
		this.insert(`![${description}](${url})`);
	}

	private get textarea(): HTMLTextAreaElement | undefined {
		return this.field().textareaRef()?.nativeElement;
	}

	private selection(): string {
		const textarea = this.textarea;
		return (
			textarea?.value.slice(
				textarea.selectionStart,
				textarea.selectionEnd,
			) ?? ''
		);
	}

	private insert(text: string): void {
		const textarea = this.textarea;
		if (!textarea || this.pending()) return;
		textarea.focus();

		// setRangeText ignores maxlength, and the API refuses longer texts.
		const length =
			textarea.value.length - this.selection().length + text.length;
		if (length > this.maxLength) return;

		textarea.setRangeText(
			text,
			textarea.selectionStart,
			textarea.selectionEnd,
			'end',
		);
		this.draftChange.emit(textarea.value);
	}
}
