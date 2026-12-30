import { isPlatformBrowser } from '@angular/common';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { defer, lastValueFrom, Observable, timeout } from 'rxjs';

/**
 * Garante que só uma aba por vez use o refresh token, que o servidor troca a
 * cada uso: quem chega com o token já trocado é tratado como sessão roubada.
 */
@Injectable({
	providedIn: 'root',
})
export class RefreshLockService {
	private readonly platformId = inject(PLATFORM_ID);

	private readonly LOCK_KEY = 'gatuno-refresh-lock';
	/** Sem limite, uma requisição sem resposta prenderia todas as abas. */
	private readonly TURN_LIMIT_MS = 20_000;
	/** Maior que a vez: a trava só vence depois que a tarefa foi cancelada. */
	private readonly STORAGE_LOCK_EXPIRY_MS = 25_000;
	private readonly LOCK_SETTLE_MS = 50;
	private readonly LOCK_POLL_MS = 200;

	/**
	 * Executa a tarefa na vez desta aba; a vez termina junto com a tarefa, que
	 * é cancelada se passar do limite.
	 * @param maxWaitMs se a vez não chegar nesse prazo, falha sem executar.
	 */
	run<T>(task: () => Observable<T>, maxWaitMs?: number): Observable<T> {
		if (!isPlatformBrowser(this.platformId)) return defer(task);

		return defer(() => {
			const runTask = () =>
				lastValueFrom(task().pipe(timeout(this.TURN_LIMIT_MS)));
			// navigator.locks só existe em contexto seguro (HTTPS ou localhost).
			return navigator.locks
				? navigator.locks.request(
						this.LOCK_KEY,
						{
							signal:
								maxWaitMs === undefined
									? undefined
									: AbortSignal.timeout(maxWaitMs),
						},
						runTask,
					)
				: this.runWithStorageLock(runTask, maxWaitMs);
		}) as Observable<T>;
	}

	private async runWithStorageLock<T>(
		runTask: () => Promise<T>,
		maxWaitMs = Number.POSITIVE_INFINITY,
	): Promise<T> {
		const ticket = await this.acquireStorageLock(Date.now() + maxWaitMs);
		try {
			return await runTask();
		} finally {
			if (localStorage.getItem(this.LOCK_KEY) === ticket) {
				localStorage.removeItem(this.LOCK_KEY);
			}
		}
	}

	private async acquireStorageLock(deadline: number): Promise<string> {
		while (Date.now() < deadline) {
			if (this.isStorageLockFree()) {
				const ticket = `${Date.now()}:${Math.random()}`;
				localStorage.setItem(this.LOCK_KEY, ticket);
				// localStorage não tem escrita condicional: se duas abas
				// gravarem juntas, vale a última, e a outra percebe aqui.
				await this.wait(this.LOCK_SETTLE_MS);
				if (localStorage.getItem(this.LOCK_KEY) === ticket) {
					return ticket;
				}
			}
			await this.wait(this.LOCK_POLL_MS);
		}
		throw new Error('A vez do refresh não chegou no prazo');
	}

	private isStorageLockFree(): boolean {
		const ticket = localStorage.getItem(this.LOCK_KEY);
		if (!ticket) return true;
		// Uma aba fechada no meio da vez não solta a trava; ela vence sozinha.
		const age = Date.now() - Number.parseInt(ticket, 10);
		return !(age < this.STORAGE_LOCK_EXPIRY_MS);
	}

	private wait(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}
