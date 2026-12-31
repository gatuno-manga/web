import { NgClass } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	ChangeDetectorRef,
	Component,
	computed,
	ElementRef,
	forwardRef,
	inject,
	input,
	model,
	output,
	signal,
	viewChild,
} from '@angular/core';
import {
	ControlValueAccessor,
	NG_VALUE_ACCESSOR,
	ValidationErrors,
} from '@angular/forms';
import { API_SYMBOLS } from '@shared/validators/min-symbol.validator';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

export type TextInputAppearance = 'floating' | 'outlined';

@Component({
	selector:
		'app-input[type="text"], app-input[type="email"], app-input[type="number"]',
	imports: [IconsComponent, NgClass],
	providers: [
		{
			provide: NG_VALUE_ACCESSOR,
			useExisting: forwardRef(() => TextInputComponent),
			multi: true,
		},
	],
	standalone: true,
	templateUrl: './text-input.component.html',
	styleUrl: './text-input.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	// The id belongs to the inner field: repeated on the host, it takes the label.
	host: { '[attr.id]': 'null' },
})
export class TextInputComponent implements ControlValueAccessor {
	focus = output<void>();
	blur = output<void>();
	inputRef = viewChild<ElementRef<HTMLInputElement>>('input');

	id = input<string>();
	label = input<string>('');
	type = input<string>('text');
	placeholder = input<string>('');
	autocomplete = input<string>('');
	showLabel = input<boolean>(true);
	/** Name of a field that shows no label. */
	ariaLabel = input<string | null>(null);
	appearance = input<TextInputAppearance>('floating');
	/** Id of an outside message, such as the alert of the whole form. */
	describedBy = input<string | null>(null);
	value = model<string>('');
	errors = input<ValidationErrors | null | undefined>(null);
	touched = input<boolean>(false);
	rightIconInput = input<string | null>(null, { alias: 'rightIcon' });
	leftIconInput = input<string | null>(null, { alias: 'leftIcon' });
	leftIconClick = input<(() => void) | undefined>();
	rightIconClick = input<(() => void) | undefined>();

	// Password strength and rules (safe defaults for base component)
	showStrength = input<boolean>(false);
	showRules = input<boolean>(false);
	passwordRequirements = computed(
		() => [] as { label: string; met: boolean }[],
	);
	strengthScore = computed(() => 0);

	isFocused = false;
	firstLostFocus = signal(false);

	protected readonly showPassword = signal(false);
	protected readonly isPassword = computed(() => this.type() === 'password');
	protected readonly isOutlined = computed(
		() => this.appearance() === 'outlined',
	);

	protected togglePasswordVisibility(): void {
		this.showPassword.update((shown) => !shown);
	}

	protected readonly describedByIds = computed(() => {
		const ids = [
			this.describedBy(),
			this.isPassword() && this.showRules() ? `${this.id()}-rules` : null,
			this.errorMessages().length && this.id()
				? `${this.id()}-error`
				: null,
		].filter(Boolean);
		return ids.length ? ids.join(' ') : null;
	});

	inputErrorMessages: {
		[key: string]: string;
	} = {
		required: 'Este campo é obrigatório',
		email: 'Insira um endereço de e-mail válido',
		minlength: 'Não pode ser menor que {{requiredLength}} caracteres',
		maxlength: 'Não pode ser maior que {{requiredLength}} caracteres',
		minUppercase:
			'Deve conter pelo menos {{requiredLength}} letra(s) maiúscula(s)',
		minLowercase:
			'Deve conter pelo menos {{requiredLength}} letra(s) minúscula(s)',
		minNumber: 'Deve conter pelo menos {{requiredLength}} número(s)',
		minSymbol: 'Deve conter pelo menos {{requiredLength}} símbolo(s)',
	};

	onLeftIconClick(event: MouseEvent): void {
		event.stopPropagation();
		const clickFn = this.leftIconClick();
		if (clickFn) {
			clickFn();
		}
	}

	onRightIconClick(event: MouseEvent): void {
		event.stopPropagation();
		const clickFn = this.rightIconClick();
		if (clickFn) {
			clickFn();
		}
	}

	onFocus(): void {
		this.isFocused = true;
		this.focus.emit();
	}

	onBlur(_value: string): void {
		this.isFocused = false;
		this.firstLostFocus.set(true);
		this.blur.emit();
	}

	constructor() {
		this.keepWhatWasTypedBeforeHydration();
	}

	/** Hydration writes the empty initial value over a server-rendered field. */
	private keepWhatWasTypedBeforeHydration(): void {
		const field =
			inject<ElementRef<HTMLElement>>(
				ElementRef,
			).nativeElement.querySelector('input');
		if (!field || field.value === field.defaultValue) return;

		const typed = field.value;
		const changeDetector = inject(ChangeDetectorRef);
		afterNextRender(() => {
			this.value.set(typed);
			this.onChange(typed);
			changeDetector.markForCheck();
		});
	}

	isDisabled = signal<boolean>(false);

	setDisabledState(isDisabled: boolean): void {
		this.isDisabled.set(isDisabled);
	}

	onTouchedInternal(): void {
		this.onTouched();
	}

	writeValue(value: string): void {
		this.value.set(value || '');
	}

	registerOnChange(fn: (value: string) => void): void {
		this.onChange = fn;
	}

	registerOnTouched(fn: () => void): void {
		this.onTouched = fn;
	}

	onInput(event: Event): void {
		const target = event.target as HTMLInputElement;
		this.value.set(target.value);
		this.onChange(target.value);
		this.onTouched();
	}

	onChange: (value: string) => void = () => {};
	onTouched: () => void = () => {};

	getInputElement(): HTMLInputElement | null {
		return this.inputRef()?.nativeElement || null;
	}

	errorMessages = computed<string[]>(() => {
		const errorsValue = this.errors();
		// Outlined fields leave the moment to the form: an error that shows up on
		// blur moves the button being clicked, and the click is lost.
		const canShow = this.isOutlined()
			? this.touched()
			: this.firstLostFocus();
		if (errorsValue && canShow) {
			const errorKeys = Object.keys(errorsValue);
			if (errorKeys.length > 0) {
				const messages = errorKeys.map((key) => {
					const message = this.inputErrorMessages[key];

					if (message) {
						if (
							typeof errorsValue[key] === 'object' &&
							errorsValue[key] !== null
						) {
							for (const prop in errorsValue[key]) {
								if (Object.hasOwn(errorsValue[key], prop)) {
									return message.replace(
										`{{${prop}}}`,
										errorsValue[key][prop] || '',
									);
								}
							}
						}
						return message;
					} else if (typeof errorsValue[key] === 'string') {
						return errorsValue[key];
					}

					return `error ${key}`;
				});
				const visible = messages.filter((msg) => msg !== '');
				return this.isOutlined() ? visible.slice(0, 1) : visible;
			}
		}
		return [];
	});
}

@Component({
	selector: 'app-input[type="password"]',
	imports: [IconsComponent, NgClass],
	providers: [
		{
			provide: NG_VALUE_ACCESSOR,
			useExisting: forwardRef(() => PasswordInputComponent),
			multi: true,
		},
	],
	standalone: true,
	templateUrl: './text-input.component.html',
	styleUrl: './text-input.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	// The id belongs to the inner field: repeated on the host, it takes the label.
	host: { '[attr.id]': 'null' },
})
export class PasswordInputComponent extends TextInputComponent {
	override passwordRequirements = computed(() => {
		const val = this.value();
		return [
			{ label: 'Mínimo de 8 caracteres', met: val.length >= 8 },
			{ label: 'Uma letra maiúscula', met: /[A-Z]/.test(val) },
			{ label: 'Uma letra minúscula', met: /[a-z]/.test(val) },
			{ label: 'Um número', met: /[0-9]/.test(val) },
			{ label: 'Um símbolo (@, #, !)', met: API_SYMBOLS.test(val) },
		];
	});

	override strengthScore = computed(
		() => this.passwordRequirements().filter((r) => r.met).length,
	);
}
