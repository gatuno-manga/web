import { HttpErrorResponse } from '@angular/common/http';

/**
 * Failures that have nothing to do with what the person typed. Anything else
 * gets the `fallback` of the form, which never says whether the account exists.
 */
export function authErrorMessage(error: unknown, fallback: string): string {
	if (!(error instanceof HttpErrorResponse)) return fallback;

	// The service worker answers 504 when the network fails.
	if (error.status === 0 || error.status === 504) {
		return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.';
	}
	if (error.status === 429) {
		return 'Muitas tentativas. Aguarde um minuto e tente de novo.';
	}
	if (error.status >= 500) {
		return 'O servidor falhou. Tente de novo em instantes.';
	}
	return fallback;
}
