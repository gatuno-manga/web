import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { NotificationService } from '@core/services/notification/notification.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { WINDOW } from '@core/tokens/window.token';
import { filter, fromEvent, interval, merge, throttleTime } from 'rxjs';
import { FullscreenService } from './fullscreen.service';
import { OngoingWorkService } from './ongoing-work.service';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const MIN_TIME_BETWEEN_CHECKS_MS = 60 * 1000;
const TEXT_FIELD = 'input, textarea, [contenteditable]';

/**
 * Leva a aba para a versão nova do site na próxima troca de página.
 *
 * Uma aba fica presa à versão com que foi aberta até uma carga completa. Fazer
 * essa carga quando a pessoa já está saindo da página não interrompe a leitura
 * nem apaga o que ela esteja escrevendo.
 */
@Injectable({
	providedIn: 'root',
})
export class UpdateService {
	private readonly swUpdate = inject(SwUpdate);
	private readonly router = inject(Router);
	private readonly window = inject(WINDOW);
	private readonly document = inject(DOCUMENT);
	private readonly destroyRef = inject(DestroyRef);
	private readonly network = inject(NetworkStatusService);
	private readonly fullscreen = inject(FullscreenService);
	private readonly ongoingWork = inject(OngoingWorkService);
	private readonly notifications = inject(NotificationService);

	private needsFullLoad = false;

	start(): void {
		if (!this.swUpdate.isEnabled) return;

		merge(
			this.swUpdate.versionUpdates.pipe(
				filter(({ type }) => type === 'VERSION_READY'),
			),
			this.swUpdate.unrecoverable,
		)
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe(() => {
				this.needsFullLoad = true;
			});

		this.router.events
			.pipe(
				filter((event) => event instanceof NavigationStart),
				takeUntilDestroyed(this.destroyRef),
			)
			.subscribe((event) => this.updateOnPageChange(event));

		merge(
			fromEvent(this.document, 'visibilitychange'),
			interval(CHECK_INTERVAL_MS),
		)
			.pipe(
				filter(() => this.document.visibilityState === 'visible'),
				throttleTime(MIN_TIME_BETWEEN_CHECKS_MS),
				takeUntilDestroyed(this.destroyRef),
			)
			.subscribe(() => {
				this.swUpdate.checkForUpdate().catch((error) => {
					console.warn('Falha ao procurar versão nova', error);
				});
			});
	}

	private updateOnPageChange({
		url,
		navigationTrigger,
	}: NavigationStart): void {
		if (!this.needsFullLoad || !this.router.navigated) return;
		// No Voltar o navegador já mudou de entrada no histórico; abrir a URL de
		// novo criaria outra e apagaria o Avançar.
		if (navigationTrigger === 'popstate') return;
		if (pathOf(url) === pathOf(this.router.url)) return;
		if (!this.network.isOnline()) return;
		if (this.fullscreen.isFullscreen()) return;
		if (this.ongoingWork.isWorking()) return;
		// A busca dos ajustes troca de página já na primeira letra digitada.
		if (this.document.activeElement?.matches(TEXT_FIELD)) return;
		if (this.isShowingNotice()) return;
		// Ao entrar na conta, o envio do que foi lido como visitante começa junto
		// com a saída da página de login e não é retomado se for interrompido.
		if (this.router.url.startsWith('/auth/')) return;

		const navigation = this.router.currentNavigation();
		navigation?.abort();
		if (navigation?.extras.replaceUrl) {
			this.window.location.replace(url);
		} else {
			this.window.location.assign(url);
		}
	}

	/** O aviso costuma explicar a própria troca de página, como na sessão expirada. */
	private isShowingNotice(): boolean {
		return (
			this.notifications.toasts().length > 0 ||
			this.notifications.overlays().length > 0 ||
			this.notifications.modal() !== null
		);
	}
}

function pathOf(url: string): string {
	return url.split(/[?#]/)[0];
}
