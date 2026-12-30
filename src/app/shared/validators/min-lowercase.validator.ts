import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

export function minLowercaseValidator(minLowercase: number = 1): ValidatorFn {
	return (control: AbstractControl): ValidationErrors | null => {
		const value = control.value;
		if (value) {
			const match = value.match(/[a-z]/g);
			const count = match ? match.length : 0;
			if (count < minLowercase) {
				return {
					minLowercase: {
						requiredLength: minLowercase,
						actualLength: count,
					},
				};
			}
		}
		return null;
	};
}
