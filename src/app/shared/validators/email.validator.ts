import { AbstractControl, ValidationErrors, Validators } from '@angular/forms';

/** `Validators.email` accepts an address without a domain ending; the API does not. */
export function emailValidator(
	control: AbstractControl<string>,
): ValidationErrors | null {
	if (!control.value) return null;
	return /\.[^\s@.]{2,}$/.test(control.value)
		? Validators.email(control)
		: { email: true };
}
