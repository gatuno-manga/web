import { Inject, Injectable } from '@angular/core';
import { WINDOW } from '@core/tokens/window.token';
import {
	LogLevel,
	logConnectionEvent,
	logWebSocketError,
} from '@shared/utils/websocket-logger.utils';

/**
 * Serviço especializado no registro de Background Sync do Service Worker.
 * Isola a lógica de infraestrutura do navegador.
 */
@Injectable({
	providedIn: 'root',
})
export class BackgroundSyncRegistrationService {
	private readonly serviceName = 'BackgroundSyncRegistration';
	private isBrowser: boolean;

	constructor(@Inject(WINDOW) private window: Window) {
		this.isBrowser = typeof this.window.location !== 'undefined';
	}

	/**
	 * Registra o evento de Background Sync no Service Worker.
	 * @param tagName O nome da tag para o evento de sincronização.
	 */
	async register(tagName: string): Promise<void> {
		if (
			!this.isBrowser ||
			!('serviceWorker' in navigator) ||
			!('SyncManager' in window)
		) {
			return;
		}

		try {
			const registration = await navigator.serviceWorker.ready;
			// Usando interseção de tipos pois SyncManager não está no tipo padrão de ServiceWorkerRegistration em todos os ambientes
			await (
				registration as ServiceWorkerRegistration & {
					sync: { register: (tag: string) => Promise<void> };
				}
			).sync.register(tagName);

			logConnectionEvent(
				this.serviceName,
				'sync',
				`Background Sync registrado: ${tagName}`,
				LogLevel.INFO,
			);
		} catch (err) {
			logWebSocketError(
				this.serviceName,
				err,
				`Falha ao registrar Background Sync (${tagName})`,
			);
			throw err;
		}
	}

	/**
	 * Atende o Service Worker quando ele pede que a página sincronize, porque só
	 * a página pode renovar a sessão.
	 * @returns função que deixa de atender.
	 */
	onSync(tagName: string, sync: () => Promise<void>): () => void {
		if (!this.isBrowser || !('serviceWorker' in navigator)) {
			return () => {};
		}

		const listener = async (event: MessageEvent) => {
			if (
				event.data?.type !== 'background-sync' ||
				event.data.tag !== tagName
			) {
				return;
			}
			try {
				await sync();
			} finally {
				event.ports[0]?.postMessage('done');
			}
		};
		navigator.serviceWorker.addEventListener('message', listener);
		return () =>
			navigator.serviceWorker.removeEventListener('message', listener);
	}
}
