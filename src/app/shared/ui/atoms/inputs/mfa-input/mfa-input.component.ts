import {
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	forwardRef,
	input,
	QueryList,
	signal,
	ViewChildren,
} from '@angular/core';
import {
	ControlValueAccessor,
	NG_VALUE_ACCESSOR,
	ReactiveFormsModule,
} from '@angular/forms';

@Component({
	selector: 'app-mfa-input',
	standalone: true,
	imports: [ReactiveFormsModule],
	providers: [
		{
			provide: NG_VALUE_ACCESSOR,
			useExisting: forwardRef(() => MfaInputComponent),
			multi: true,
		},
	],
	templateUrl: './mfa-input.component.html',
	styleUrl: './mfa-input.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MfaInputComponent implements ControlValueAccessor {
	label = input<string>('Código de verificação');
	invalid = input<boolean>(false);
	describedBy = input<string | null>(null);

	digits = signal<string[]>(Array(6).fill(''));
	isDisabled = signal<boolean>(false);
	@ViewChildren('inputBox') inputBoxes!: QueryList<
		ElementRef<HTMLInputElement>
	>;

	onChange: (value: string) => void = () => {};
	onTouched: () => void = () => {};

	writeValue(value: string): void {
		this.digits.set(
			Array.from({ length: 6 }, (_, i) => String(value ?? '')[i] ?? ''),
		);
	}

	registerOnChange(fn: (value: string) => void): void {
		this.onChange = fn;
	}

	registerOnTouched(fn: () => void): void {
		this.onTouched = fn;
	}

	setDisabledState(isDisabled: boolean): void {
		this.isDisabled.set(isDisabled);
	}

	onInput(index: number, event: Event): void {
		const input = event.target as HTMLInputElement;
		const typed = input.value.replace(/\D/g, '').slice(0, 6 - index);

		this.fill(index, typed || (input.value ? this.digits()[index] : ''));
		input.value = this.digits()[index];

		if (typed) this.focusBox(index + typed.length);
	}

	onKeyDown(index: number, event: KeyboardEvent): void {
		if (event.key === 'Backspace' && !this.digits()[index] && index > 0) {
			this.focusBox(index - 1);
		}
	}

	onPaste(event: ClipboardEvent): void {
		event.preventDefault();
		const pasted = (event.clipboardData?.getData('text') ?? '')
			.replace(/\D/g, '')
			.slice(0, 6);
		if (!pasted) return;

		this.fill(0, pasted);
		this.focusBox(pasted.length);
	}

	private fill(start: number, value: string): void {
		this.digits.update((digits) =>
			digits.map((digit, i) => {
				if (i === start && !value) return '';
				return value[i - start] ?? digit;
			}),
		);
		this.onChange(this.digits().join(''));
		this.onTouched();
	}

	private focusBox(index: number): void {
		this.inputBoxes.get(Math.min(index, 5))?.nativeElement.focus();
	}
}
