import {
	ChangeDetectionStrategy,
	Component,
	forwardRef,
	input,
	model,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

@Component({
	selector: 'app-switch',
	standalone: true,
	imports: [],
	providers: [
		{
			provide: NG_VALUE_ACCESSOR,
			useExisting: forwardRef(() => SwitchComponent),
			multi: true,
		},
	],
	templateUrl: './switch.component.html',
	styleUrl: './switch.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	// O nome acessível pertence ao <input> interno, não ao elemento host.
	host: { '[attr.aria-label]': 'null' },
})
export class SwitchComponent implements ControlValueAccessor {
	value = model<boolean>(false);
	disabled = model<boolean>(false);

	/** Nome acessível, para quando não há texto projetado */
	ariaLabel = input<string | null>(null, { alias: 'aria-label' });

	onChange: (value: boolean) => void = () => {};
	onTouched: () => void = () => {};

	onSwitchChange(event: Event): void {
		const input = event.target as HTMLInputElement;
		const newValue = input.checked;
		this.value.set(newValue);
		this.onChange(newValue);
		this.onTouched();
	}

	writeValue(value: boolean | null | undefined): void {
		this.value.set(!!value);
	}

	registerOnChange(fn: (value: boolean) => void): void {
		this.onChange = fn;
	}

	registerOnTouched(fn: () => void): void {
		this.onTouched = fn;
	}

	setDisabledState(isDisabled: boolean): void {
		this.disabled.set(isDisabled);
	}
}
