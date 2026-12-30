import { HttpErrorResponse } from '@angular/common/http';
import { authErrorMessage } from './auth-error-message.util';

describe('authErrorMessage', () => {
	const message = (status: number) =>
		authErrorMessage(new HttpErrorResponse({ status }), 'fallback');

	it('treats the 504 of the service worker as a lost connection', () => {
		expect(message(0)).toContain('Sem conexão');
		expect(message(504)).toBe(message(0));
	});

	it('explains rate limiting and server failures', () => {
		expect(message(429)).toContain('Muitas tentativas');
		expect(message(500)).toContain('servidor falhou');
	});

	it('leaves refusals and unknown errors to the form', () => {
		expect(message(401)).toBe('fallback');
		expect(authErrorMessage(new Error('x'), 'fallback')).toBe('fallback');
	});
});
