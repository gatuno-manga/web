import { HttpErrorResponse } from '@angular/common/http';
import {
	HttpClientTestingModule,
	HttpTestingController,
	TestRequest,
} from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { NotificationService } from '@core/services/notification/notification.service';
import { CrossTabSyncService } from '@core/services/storage/cross-tab-sync.service';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { CookieService } from './cookie.service';
import { CsrfService } from './csrf.service';
import { REFRESH_ERROR_CODES } from './refresh-error.util';
import { RefreshLockService } from './refresh-lock.service';
import { UserTokenService } from './user-token.service';

const STORAGE_KEYS = [
	'gatuno-session-intent',
	'gatuno-csrf-token',
	'gatuno-refresh-lock',
];

/** Cada aba tem os próprios serviços; cookies e localStorage são de todas. */
interface Tab {
	tokens: UserTokenService;
	auth: AuthService;
	injector: EnvironmentInjector;
}

describe('Sessão com várias abas abertas', () => {
	let httpMock: HttpTestingController;
	let cookies: Map<string, string>;
	let tabs: Tab[];

	const limit = (tab: Tab, name: string, ms: number) => {
		const target =
			name === 'LOGOUT_STEP_LIMIT_MS'
				? tab.auth
				: tab.injector.get(RefreshLockService);
		(target as any)[name] = ms;
	};

	const createToken = (id: string, expiresInSec: number) => {
		const exp = Math.floor(Date.now() / 1000) + expiresInSec;
		const payload = btoa(JSON.stringify({ sub: 'user-1', jti: id, exp }));
		return `header.${payload}.signature`;
	};

	const openTab = (): Tab => {
		const injector = createEnvironmentInjector(
			[
				UserTokenService,
				AuthService,
				CsrfService,
				CrossTabSyncService,
				RefreshLockService,
				{
					provide: Router,
					useValue: { url: '/', navigate: () => {} },
				},
				{ provide: NotificationService, useValue: { show: () => {} } },
			],
			TestBed.inject(EnvironmentInjector),
		);
		const tab = {
			tokens: injector.get(UserTokenService),
			auth: injector.get(AuthService),
			injector,
		};
		tabs.push(tab);
		return tab;
	};

	const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

	const pendingRequests = (path: string): TestRequest[] =>
		httpMock.match((r) => r.url.endsWith(path));

	const nextRequest = async (path: string): Promise<TestRequest> => {
		for (let attempt = 0; attempt < 200; attempt += 1) {
			const [request] = pendingRequests(path);
			if (request) return request;
			await settle(5);
		}
		throw new Error(`Nenhuma requisição para ${path}`);
	};

	/** Como o interceptor faz: 401 do refresh encerra a sessão. */
	const refresh = (tab: Tab, rejectedToken?: string) =>
		firstValueFrom(tab.tokens.refreshTokens(rejectedToken)).then(
			({ accessToken }) => accessToken,
			(error) => {
				if (
					error instanceof HttpErrorResponse &&
					error.status === 401
				) {
					tab.tokens.removeTokens(true);
				}
				return error as Error;
			},
		);

	const signIn = (token: string) => {
		cookies.set('accessToken', token);
		localStorage.setItem('gatuno-session-intent', 'true');
		localStorage.setItem('gatuno-csrf-token', 'csrf-1');
	};

	beforeEach(() => {
		for (const key of STORAGE_KEYS) localStorage.removeItem(key);
		cookies = new Map();
		tabs = [];
		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				{
					provide: CookieService,
					useValue: {
						get: (key: string) => cookies.get(key) ?? '',
						set: (key: string, value: string) =>
							cookies.set(key, value),
						delete: (key: string) => cookies.delete(key),
					},
				},
			],
		});
		httpMock = TestBed.inject(HttpTestingController);
	});

	afterEach(() => {
		for (const { tokens, injector } of tabs) {
			tokens.removeTokens();
			injector.destroy();
		}
		for (const key of STORAGE_KEYS) localStorage.removeItem(key);
	});

	const lockScenarios = [
		{ name: 'com navigator.locks', hasWebLocks: true },
		{ name: 'sem navigator.locks', hasWebLocks: false },
	];

	for (const { name, hasWebLocks } of lockScenarios) {
		describe(name, () => {
			beforeEach(() => {
				if (!hasWebLocks) {
					vi.spyOn(navigator, 'locks', 'get').mockReturnValue(
						undefined as unknown as LockManager,
					);
				}
			});

			it('deve gastar o refresh token uma vez e entregar o novo token a todas', async () => {
				signIn(createToken('expirado', -10));
				const renewed = createToken('novo', 900);
				const results = [openTab(), openTab(), openTab()].map((tab) =>
					refresh(tab),
				);

				const request = await nextRequest('/auth/refresh');
				await settle();
				expect(pendingRequests('/auth/refresh').length).toBe(0);
				request.flush({ accessToken: renewed, csrfToken: 'csrf-2' });

				expect(await Promise.all(results)).toEqual([
					renewed,
					renewed,
					renewed,
				]);
				expect(pendingRequests('/auth/refresh').length).toBe(0);
				await settle();
				for (const { tokens } of tabs) {
					expect(tokens.accessToken).toBe(renewed);
					expect(tokens.csrfToken).toBe('csrf-2');
				}
			});

			it('deve encerrar a sessão no servidor só depois do refresh em andamento em outra aba', async () => {
				signIn(createToken('expirado', -10));
				const [refreshing, leaving] = [openTab(), openTab()];
				const refreshed = refresh(refreshing);
				const request = await nextRequest('/auth/refresh');

				const loggedOut = firstValueFrom(leaving.auth.logout());
				await settle();
				expect(pendingRequests('/auth/logout').length).toBe(0);

				request.flush({
					accessToken: createToken('novo', 900),
					csrfToken: 'csrf-2',
				});
				await refreshed;
				const logout = await nextRequest('/auth/logout');
				expect(logout.request.headers.get('x-csrf-token')).toBe(
					'csrf-2',
				);
				logout.flush({});
				await loggedOut;
				await settle();

				expect(cookies.has('accessToken')).toBe(false);
				for (const { tokens } of tabs) {
					expect(tokens.accessToken).toBeNull();
					expect(tokens.hasValidRefreshToken).toBe(false);
				}
			});

			it('deve renovar na aba seguinte, sem deslogar, quando o refresh da primeira nunca responde', async () => {
				signIn(createToken('expirado', -10));
				const [stuck, waiting] = [openTab(), openTab()];
				limit(stuck, 'TURN_LIMIT_MS', 150);
				const stuckResult = refresh(stuck);
				const stuckRequest = await nextRequest('/auth/refresh');
				const waitingResult = refresh(waiting);

				expect(await stuckResult).toBeInstanceOf(Error);
				expect(stuckRequest.cancelled).toBe(true);
				expect(stuck.tokens.hasValidRefreshToken).toBe(true);

				const renewed = createToken('novo', 900);
				(await nextRequest('/auth/refresh')).flush({
					accessToken: renewed,
				});
				expect(await waitingResult).toBe(renewed);
				await settle();
				expect(stuck.tokens.accessToken).toBe(renewed);
			});

			it('deve sair mesmo com o refresh de outra aba sem resposta', async () => {
				signIn(createToken('atual', 900));
				const [stuck, leaving] = [openTab(), openTab()];
				limit(leaving, 'LOGOUT_STEP_LIMIT_MS', 150);
				const stuckResult = refresh(stuck);
				const stuckRequest = await nextRequest('/auth/refresh');

				const loggedOut = firstValueFrom(leaving.auth.logout());
				(await nextRequest('/auth/logout')).flush({});
				await loggedOut;

				expect(await stuckResult).toBeInstanceOf(Error);
				expect(stuckRequest.cancelled).toBe(true);
				expect(cookies.has('accessToken')).toBe(false);
				for (const { tokens } of tabs) {
					expect(tokens.accessToken).toBeNull();
					expect(tokens.hasValidRefreshToken).toBe(false);
				}
			});
		});
	}

	it('deve sair neste aparelho mesmo que o servidor nunca responda', async () => {
		signIn(createToken('atual', 900));
		const [leaving, other] = [openTab(), openTab()];
		limit(leaving, 'LOGOUT_STEP_LIMIT_MS', 100);

		const loggedOut = firstValueFrom(leaving.auth.logout());
		const request = await nextRequest('/auth/logout');
		await loggedOut;
		await settle();

		expect(request.cancelled).toBe(true);
		expect(cookies.has('accessToken')).toBe(false);
		expect(other.tokens.accessToken).toBeNull();
	});

	it('deve renovar o token vencido e repetir o logout, para não deixar a sessão viva no servidor', async () => {
		signIn(createToken('expirado', -10));
		const tab = openTab();
		const loggedOut = firstValueFrom(tab.auth.logout());

		(await nextRequest('/auth/logout')).flush(
			{},
			{ status: 401, statusText: 'Unauthorized' },
		);
		(await nextRequest('/auth/refresh')).flush({
			accessToken: createToken('novo', 900),
			csrfToken: 'csrf-2',
		});
		const logout = await nextRequest('/auth/logout');
		expect(logout.request.headers.get('x-csrf-token')).toBe('csrf-2');
		logout.flush({});
		await loggedOut;

		expect(tab.tokens.accessToken).toBeNull();
	});

	it('não deve trocar um login novo pela resposta atrasada do refresh da sessão encerrada', async () => {
		signIn(createToken('expirado', -10));
		const tab = openTab();
		const result = refresh(tab);
		const request = await nextRequest('/auth/refresh');

		tab.tokens.removeTokens();
		const newSession = createToken('login', 900);
		tab.tokens.setTokens(newSession, 'csrf-login');

		expect(await result).toBeInstanceOf(Error);
		expect(request.cancelled).toBe(true);
		expect(tab.tokens.accessToken).toBe(newSession);
	});

	it('não deve renovar de novo por um 401 atrasado do token que outra aba já trocou', async () => {
		const old = createToken('antigo', 30);
		signIn(old);
		const [first, second] = [openTab(), openTab()];
		const renewed = createToken('novo', 900);

		const firstResult = refresh(first, old);
		(await nextRequest('/auth/refresh')).flush({ accessToken: renewed });
		await firstResult;
		await settle();

		expect(await refresh(second, old)).toBe(renewed);
		expect(pendingRequests('/auth/refresh').length).toBe(0);
	});

	it('deve usar o token do cookie quando o aviso da outra aba ainda não chegou', async () => {
		signIn(createToken('expirado', -10));
		const tab = openTab();
		const renewed = createToken('novo', 900);
		cookies.set('accessToken', renewed);

		expect(await refresh(tab)).toBe(renewed);
		expect(tab.tokens.accessToken).toBe(renewed);
		expect(pendingRequests('/auth/refresh').length).toBe(0);
	});

	it('deve usar o token CSRF que outra aba gravou antes que o aviso dela chegue', () => {
		signIn(createToken('atual', 900));
		const tab = openTab();
		localStorage.setItem('gatuno-csrf-token', 'csrf-2');

		expect(tab.tokens.csrfToken).toBe('csrf-2');
	});

	it('deve tentar na aba seguinte, sem deslogar, quando a aba da vez fica sem rede', async () => {
		const expired = createToken('expirado', -10);
		signIn(expired);
		const [first, second] = [openTab(), openTab()];
		const firstResult = refresh(first);
		const secondResult = refresh(second);
		const renewed = createToken('novo', 900);

		(await nextRequest('/auth/refresh')).error(new ProgressEvent('error'));
		expect(await firstResult).toBeInstanceOf(HttpErrorResponse);
		expect(first.tokens.hasValidRefreshToken).toBe(true);

		(await nextRequest('/auth/refresh')).flush({ accessToken: renewed });
		expect(await secondResult).toBe(renewed);
		await settle();
		expect(first.tokens.accessToken).toBe(renewed);
	});

	it('deve deslogar todas com um único refresh quando a sessão morreu no servidor', async () => {
		signIn(createToken('expirado', -10));
		const [first, second] = [openTab(), openTab()];
		const results = [refresh(first), refresh(second)];

		(await nextRequest('/auth/refresh')).flush(
			{ code: REFRESH_ERROR_CODES.REFRESH_SESSION_NOT_FOUND },
			{ status: 401, statusText: 'Unauthorized' },
		);
		await Promise.all(results);
		await settle();

		expect(pendingRequests('/auth/refresh').length).toBe(0);
		for (const { tokens } of tabs) {
			expect(tokens.accessToken).toBeNull();
			expect(tokens.hasValidRefreshToken).toBe(false);
		}
	});

	it('não deve renovar depois que outra aba saiu enquanto esta esperava a vez', async () => {
		signIn(createToken('atual', 900));
		const [leaving, waiting] = [openTab(), openTab()];
		const loggedOut = firstValueFrom(leaving.auth.logout());
		const logout = await nextRequest('/auth/logout');

		const waitingResult = refresh(waiting);
		logout.flush({});
		await loggedOut;

		expect(await waitingResult).toBeInstanceOf(Error);
		expect(pendingRequests('/auth/refresh').length).toBe(0);
		expect(waiting.tokens.accessToken).toBeNull();
		expect(waiting.tokens.hasValidRefreshToken).toBe(false);
	});

	it('deve descartar o token que chega depois que a sessão foi encerrada', async () => {
		signIn(createToken('expirado', -10));
		const [refreshing, leaving] = [openTab(), openTab()];
		const result = refresh(refreshing);
		const request = await nextRequest('/auth/refresh');

		leaving.tokens.removeTokens();
		request.flush({ accessToken: createToken('novo', 900) });

		expect(await result).toBeInstanceOf(Error);
		await settle();
		expect(cookies.has('accessToken')).toBe(false);
		expect(localStorage.getItem('gatuno-session-intent')).toBeNull();
		expect(refreshing.tokens.accessToken).toBeNull();
		expect(leaving.tokens.accessToken).toBeNull();
	});

	it('deve manter o login feito em outra aba quando o refresh antigo recebe 401', async () => {
		signIn(createToken('expirado', -10));
		const [refreshing, signingIn] = [openTab(), openTab()];
		const result = refresh(refreshing);
		const request = await nextRequest('/auth/refresh');

		const newSession = createToken('login', 900);
		signingIn.tokens.setTokens(newSession, 'csrf-login');
		request.flush(
			{ code: REFRESH_ERROR_CODES.REFRESH_TOKEN_INVALID },
			{ status: 401, statusText: 'Unauthorized' },
		);

		expect(await result).toBe(newSession);
		await settle();
		expect(signingIn.tokens.accessToken).toBe(newSession);
	});

	it('deve encerrar a sessão quando o servidor detecta reuso do refresh token', async () => {
		signIn(createToken('expirado', -10));
		const [refreshing, other] = [openTab(), openTab()];
		const result = refresh(refreshing);
		const request = await nextRequest('/auth/refresh');

		other.tokens.setTokens(createToken('mesma-familia', 900));
		await settle();
		request.flush(
			{ code: REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED },
			{ status: 401, statusText: 'Unauthorized' },
		);

		expect(await result).toBeInstanceOf(HttpErrorResponse);
		await settle();
		expect(refreshing.tokens.accessToken).toBeNull();
		expect(other.tokens.accessToken).toBeNull();
	});
});
