import { inject } from '@angular/core';
import { NavigationError, Router } from '@angular/router';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { WINDOW } from '@core/tokens/window.token';

const CHUNK_LOAD_FAILURE =
	/dynamically imported module|importing a module script failed/i;

/**
 * Abre a rota com uma carga completa quando o chunk dela sumiu do servidor.
 *
 * Uma aba aberta antes de um deploy pede arquivos da versão antiga, que não
 * existem mais. A primeira navegação fica de fora: se ela falha, a página acabou
 * de ser carregada e recarregar de novo entraria em loop.
 */
export function reloadOnStaleChunk({ error, url }: NavigationError): void {
	if (!CHUNK_LOAD_FAILURE.test(String(error?.message))) return;
	if (!inject(Router).navigated) return;
	if (!inject(NetworkStatusService).isOnline()) return;

	inject(WINDOW).location.assign(url);
}
