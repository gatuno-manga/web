import { HttpRequest } from '@angular/common/http';
import { Environment } from '@core/tokens/environment.token';
import { buildApiUrl } from '@shared/utils/api-url.utils';

const GRAPHQL_ENDPOINT = /\/api\/graphql$/;
const READ_OPERATION = /^\s*(?:query\b|\{)/;
const WRITE_OPERATION = /\b(?:mutation|subscription)\b/;

/**
 * Decide o que o SSR pode entregar pronto ao navegador na hidratação.
 *
 * Entre os POSTs, só consultas GraphQL: reaproveitar a resposta de qualquer outro
 * pularia um efeito no servidor ou gravaria no HTML algo como os tokens de
 * `/auth/refresh`. O Angular já descarta requisições com credenciais.
 */
export function isTransferable(req: HttpRequest<unknown>): boolean {
	if (req.method !== 'POST') return true;
	if (!GRAPHQL_ENDPOINT.test(req.url)) return false;

	const query = (req.body as { query?: unknown } | null)?.query;
	return (
		typeof query === 'string' &&
		READ_OPERATION.test(query) &&
		!WRITE_OPERATION.test(query)
	);
}

/**
 * Relaciona o endereço da API visto pelo servidor ao que o navegador usa.
 *
 * A chave do cache inclui a URL, então sem isso nada é reaproveitado quando os
 * dois diferem (no Docker, `http://api:3000` e o domínio público).
 */
export function apiOriginMap(
	env: Pick<Environment, 'apiURL' | 'apiURLServer'>,
): Record<string, string> {
	const serverUrl = buildApiUrl('/', {
		isBrowser: false,
		apiUrl: env.apiURL,
		apiUrlServer: env.apiURLServer,
	});
	if (!URL.canParse(serverUrl) || !URL.canParse(env.apiURL)) return {};

	return { [new URL(serverUrl).origin]: new URL(env.apiURL).origin };
}
