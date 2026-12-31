import { isUuid } from './uuid.utils';

describe('isUuid', () => {
	for (const id of [
		'550e8400-e29b-41d4-a716-446655440000',
		'0190A6F2-7C1B-7D3E-8F00-1234567890AB',
	]) {
		it(`accepts ${id}, whatever its version`, () => {
			expect(isUuid(id)).toBeTrue();
		});
	}

	for (const value of [
		null,
		'',
		'../../x',
		'550e8400-e29b-41d4-a716-446655440000/../../x',
		'../550e8400-e29b-41d4-a716-446655440000',
		'550e8400-e29b-41d4-a716-446655440000\n',
		'550e8400-e29b-41d4-a716-44665544000g',
	]) {
		it(`refuses ${JSON.stringify(value)}, which could change the path of a request`, () => {
			expect(isUuid(value)).toBeFalse();
		});
	}
});
