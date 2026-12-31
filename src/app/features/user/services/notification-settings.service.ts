import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
	DestroyRef,
	Injectable,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { firstValueFrom, of } from 'rxjs';

@Injectable({
	providedIn: 'root',
})
export class NotificationSettingsService {
	private http = inject(HttpClient);
	private swPush = inject(SwPush, { optional: true });
	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);
	private ongoingWork = inject(OngoingWorkService);

	public isPushSupported = signal(false);
	public isPushEnabled = signal(false);
	/** O usuário bloqueou as notificações deste site no navegador. */
	public isPushDenied = signal(false);
	public enableAllNotifications = signal(true);

	constructor() {
		if (isPlatformBrowser(this.platformId)) {
			// Carregar preferência geral
			const savedAll = localStorage.getItem('gatuno_enable_all_notif');
			if (savedAll !== null) {
				this.enableAllNotifications.set(savedAll === 'true');
			}

			// Verificar suporte ao Push
			this.isPushSupported.set(this.swPush?.isEnabled ?? false);
			this.watchPermission();

			// Inscrever para saber se o Push está ativo
			if (this.swPush?.isEnabled) {
				this.swPush.subscription
					.pipe(takeUntilDestroyed(this.destroyRef))
					.subscribe((sub) => {
						this.isPushEnabled.set(!!sub);
					});
			}
		}
	}

	private refreshPermission(): void {
		this.isPushDenied.set(
			'Notification' in window && Notification.permission === 'denied',
		);
	}

	private watchPermission(): void {
		this.refreshPermission();
		navigator.permissions
			?.query({ name: 'notifications' })
			.then((status) => {
				const refresh = () => this.refreshPermission();
				status.addEventListener('change', refresh);
				this.destroyRef.onDestroy(() =>
					status.removeEventListener('change', refresh),
				);
			})
			.catch(() => {
				// Navegador sem essa consulta: vale o que foi lido acima.
			});
	}

	toggleAllNotifications(enable: boolean) {
		this.enableAllNotifications.set(enable);
		if (isPlatformBrowser(this.platformId)) {
			localStorage.setItem('gatuno_enable_all_notif', enable.toString());
		}
	}

	async togglePushSubscription(enable: boolean): Promise<void> {
		if (!this.isPushSupported()) {
			throw new Error(
				'Push notifications não suportadas neste navegador.',
			);
		}

		await this.ongoingWork.track(() => this.changePushSubscription(enable));
	}

	private async changePushSubscription(enable: boolean): Promise<void> {
		if (enable) {
			try {
				// 1. Pegar a chave pública do VAPID
				const res = await firstValueFrom(
					this.http.get<{ publicKey: string }>(
						'/notifications/push/vapid-key',
					),
				);
				// A chave pode vir como res.publicKey ou apenas res (se retornar plain text ou outro formato,
				// ajustamos conforme necessário, assumindo {publicKey: string})
				const vapidPublicKey = res.publicKey;

				// 2. Pedir permissão no browser e gerar subscription
				const sub = await this.swPush?.requestSubscription({
					serverPublicKey: vapidPublicKey,
				});

				// 3. Enviar para o backend
				await firstValueFrom(
					this.http.post('/notifications/push/subscribe', sub),
				);

				this.isPushEnabled.set(true);
			} catch (e) {
				console.error('Erro ao inscrever para push notifications:', e);
				this.isPushEnabled.set(false);
				this.refreshPermission();
				throw e;
			}
		} else {
			try {
				// 1. Dizer para o backend apagar
				const sub = await firstValueFrom(
					this.swPush?.subscription ?? of(null),
				);
				await firstValueFrom(
					this.http.delete('/notifications/push/unsubscribe', {
						params: { endpoint: sub?.endpoint ?? '' },
					}),
				);
				// 2. Desinscrever localmente no Service Worker
				await this.swPush?.unsubscribe();
				this.isPushEnabled.set(false);
			} catch (e) {
				console.error('Erro ao cancelar push notifications:', e);
				throw e;
			}
		}
	}
}
