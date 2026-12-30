import { isPlatformBrowser } from '@angular/common';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { defer, lastValueFrom, Observable } from 'rxjs';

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
	private readonly LOCK_TIMEOUT_MS = 10_000;
	private readonly LOCK_SETTLE_MS = 50;
	private readonly LOCK_POLL_MS = 200;

	/** Executa a tarefa na vez desta aba; a vez termina junto com a tarefa. */
	run<T>(task: () => Observable<T>): Observable<T> {
		if (!isPlatformBrowser(this.platformId)) return defer(task);

		return defer(() => {
			const runTask = () => lastValueFrom(task());
			// navigator.locks só existe em contexto seguro (HTTPS ou localhost).
			return navigator.locks
				? navigator.locks.request(this.LOCK_KEY, runTask)
				: this.runWithStorageLock(runTask);
		}) as Observable<T>;
	}

	private async runWithStorageLock<T>(runTask: () => Promise<T>): Promise<T> {
		const ticket = await this.acquireStorageLock();
		try {
			return await runTask();
		} finally {
			if (localStorage.getItem(this.LOCK_KEY) === ticket) {
				localStorage.removeItem(this.LOCK_KEY);
			}
		}
	}

	private async acquireStorageLock(): Promise<string> {
		for (;;) {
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
	}

	private isStorageLockFree(): boolean {
		const ticket = localStorage.getItem(this.LOCK_KEY);
		if (!ticket) return true;
		// Uma aba fechada no meio da vez não solta a trava; ela vence sozinha.
		const age = Date.now() - Number.parseInt(ticket, 10);
		return !(age < this.LOCK_TIMEOUT_MS);
	}

	private wait(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}
