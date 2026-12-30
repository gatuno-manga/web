import { FormControl } from '@angular/forms';
import { emailValidator } from './email.validator';
import { minLowercaseValidator } from './min-lowercase.validator';
import { minSymbolValidator } from './min-symbol.validator';

describe('validators that mirror the API', () => {
	const accepts = (
		validator: typeof emailValidator,
		value: string,
	): boolean =>
		validator(new FormControl(value, { nonNullable: true })) === null;

	it('requires the domain ending the API requires', () => {
		expect(accepts(emailValidator, 'luna@exemplo.com')).toBeTrue();
		expect(accepts(emailValidator, 'luna@exemplo')).toBeFalse();
		expect(accepts(emailValidator, 'luna.exemplo.com')).toBeFalse();
	});

	it('requires a lowercase letter', () => {
		expect(accepts(minLowercaseValidator(1), 'CERTA123!')).toBeFalse();
		expect(accepts(minLowercaseValidator(1), 'cERTA123!')).toBeTrue();
	});

	it('counts only the symbols the API counts', () => {
		expect(accepts(minSymbolValidator(1), 'Certa_123')).toBeTrue();
		expect(accepts(minSymbolValidator(1), 'Certaç123')).toBeFalse();
	});
});
