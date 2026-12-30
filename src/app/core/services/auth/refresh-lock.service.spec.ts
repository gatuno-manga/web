import { TestBed } from '@angular/core/testing';
import {
	firstValueFrom,
	NEVER,
	Observable,
	of,
	TimeoutError,
	throwError,
	timer,
} from 'rxjs';
import { finalize, map } from 'rxjs/operators';
import { RefreshLockService } from './refresh-lock.service';

const LOCK_KEY = 'gatuno-refresh-lock';

describe('RefreshLockService', () => {
	const createTab = () =>
		TestBed.runInInjectionContext(() => new RefreshLockService());

	beforeEach(() => localStorage.removeItem(LOCK_KEY));
	afterEach(() => localStorage.removeItem(LOCK_KEY));

	const scenarios = [
		{ name: 'com navigator.locks', hasWebLocks: true },
		{ name: 'sem navigator.locks (página HTTP)', hasWebLocks: false },
	];

	for (const { name, hasWebLocks } of scenarios) {
		describe(name, () => {
			beforeEach(() => {
				if (!hasWebLocks) {
					spyOnProperty(navigator, 'locks').and.returnValue(
						undefined as unknown as LockManager,
					);
				}
			});

			it('deve executar uma tarefa por vez entre as abas', async () => {
				let running = 0;
				let maxRunning = 0;
				const task = (id: number): Observable<number> => {
					running += 1;
					maxRunning = Math.max(maxRunning, running);
					return timer(30).pipe(
						map(() => id),
						finalize(() => {
							running -= 1;
						}),
					);
				};

				const results = await Promise.all(
					[1, 2, 3].map((id) =>
						firstValueFrom(createTab().run(() => task(id))),
					),
				);

				expect(results).toEqual([1, 2, 3]);
				expect(maxRunning).toBe(1);
			});

			it('deve passar a vez adiante quando a tarefa falha', async () => {
				const failure = new Error('sem rede');
				await expectAsync(
					firstValueFrom(
						createTab().run(() => throwError(() => failure)),
					),
				).toBeRejectedWith(failure);

				const result = await firstValueFrom(
					createTab().run(() => of('ok')),
				);
				expect(result).toBe('ok');
			});

			it('deve passar a vez adiante quando a tarefa nunca termina', async () => {
				const stuckTab = createTab();
				(stuckTab as any).TURN_LIMIT_MS = 100;
				let cancelled = false;
				const stuck = firstValueFrom(
					stuckTab.run(() =>
						NEVER.pipe(
							finalize(() => {
								cancelled = true;
							}),
						),
					),
				);
				const next = firstValueFrom(createTab().run(() => of('ok')));

				await expectAsync(stuck).toBeRejectedWithError(TimeoutError);
				expect(cancelled).toBeTrue();
				expect(await next).toBe('ok');
			});

			it('deve desistir da espera no limite pedido, sem executar a tarefa', async () => {
				const holder = firstValueFrom(
					createTab().run(() => timer(600)),
				);
				const task = jasmine.createSpy('task').and.returnValue(of(1));

				await expectAsync(
					firstValueFrom(createTab().run(task, 100)),
				).toBeRejected();
				await holder;
				await firstValueFrom(createTab().run(() => of('ok')));

				expect(task).not.toHaveBeenCalled();
			});
		});
	}

	describe('trava no localStorage', () => {
		beforeEach(() => {
			spyOnProperty(navigator, 'locks').and.returnValue(
				undefined as unknown as LockManager,
			);
		});

		it('deve assumir a vez de uma aba que fechou sem soltar a trava', async () => {
			localStorage.setItem(LOCK_KEY, `${Date.now() - 25_001}:morta`);

			const result = await firstValueFrom(
				createTab().run(() => of('ok')),
			);

			expect(result).toBe('ok');
			expect(localStorage.getItem(LOCK_KEY)).toBeNull();
		});

		it('não deve vencer a trava antes do limite da vez de quem a segura', () => {
			const { STORAGE_LOCK_EXPIRY_MS, TURN_LIMIT_MS } =
				createTab() as any;

			expect(STORAGE_LOCK_EXPIRY_MS).toBeGreaterThan(TURN_LIMIT_MS);
		});

		it('não deve soltar a trava que outra aba assumiu', async () => {
			const otherTicket = `${Date.now()}:outra`;

			await firstValueFrom(
				createTab().run(() => {
					localStorage.setItem(LOCK_KEY, otherTicket);
					return of('ok');
				}),
			);

			expect(localStorage.getItem(LOCK_KEY)).toBe(otherTicket);
		});
	});
});
