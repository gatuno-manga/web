import { DOCUMENT, ErrorHandler, Injectable, inject } from '@angular/core';

/**
 * Único destino dos erros que ninguém tratou. Uma ferramenta de monitoramento
 * entraria aqui.
 */
@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
	private readonly document = inject(DOCUMENT);

	handleError(error: unknown): void {
		// Sem a query: ela pode levar dados da sessão, como o returnUrl.
		console.error(
			`Erro não tratado em ${this.document.location?.pathname}:`,
			error,
		);
	}
}
