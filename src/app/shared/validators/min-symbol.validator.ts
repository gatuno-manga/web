import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** The symbols the API counts on sign-up (`isStrongPassword` of validator.js). */
export const API_SYMBOLS = /[-#!$@£%^&*()_+|~=`{}[\]:";'<>?,./\\ ]/;

export function minSymbolValidator(minSymbols: number = 1): ValidatorFn {
	return (control: AbstractControl): ValidationErrors | null => {
		const value = control.value;
		if (value) {
			const match = value.match(new RegExp(API_SYMBOLS, 'g'));
			const count = match ? match.length : 0;
			if (count < minSymbols) {
				return {
					minSymbol: {
						requiredLength: minSymbols,
						actualLength: count,
					},
				};
			}
		}
		return null;
	};
}
