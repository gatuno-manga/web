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
		expect(accepts(emailValidator, 'luna@exemplo.com')).toBe(true);
		expect(accepts(emailValidator, 'luna@exemplo')).toBe(false);
		expect(accepts(emailValidator, 'luna.exemplo.com')).toBe(false);
	});

	it('requires a lowercase letter', () => {
		expect(accepts(minLowercaseValidator(1), 'CERTA123!')).toBe(false);
		expect(accepts(minLowercaseValidator(1), 'cERTA123!')).toBe(true);
	});

	it('counts only the symbols the API counts', () => {
		expect(accepts(minSymbolValidator(1), 'Certa_123')).toBe(true);
		expect(accepts(minSymbolValidator(1), 'Certaç123')).toBe(false);
	});
});
