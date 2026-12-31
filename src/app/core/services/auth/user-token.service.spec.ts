import {
	provideHttpClient,
	withInterceptors,
	withXhr,
} from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { HttpClientRequestInterceptor } from '@core/interceptors/http-client-request.interceptor';
import { NotificationService } from '@core/services/notification/notification.service';
import {
	AuthSyncMessage,
	CrossTabSyncService,
} from '@core/services/storage/cross-tab-sync.service';
import { Role } from '@models/user.models';
import { Subject } from 'rxjs';
import type { MockedObject } from 'vitest';
import { CookieService } from './cookie.service';
import { CsrfService } from './csrf.service';
import {
	isDeadSessionRefreshError,
	REFRESH_ERROR_CODES,
} from './refresh-error.util';
import { RefreshLockService } from './refresh-lock.service';
import { UserTokenService } from './user-token.service';

describe('UserTokenService', () => {
	let service: UserTokenService;
	let httpMock: HttpTestingController;
	let cookieServiceSpy: MockedObject<CookieService>;
	let csrfServiceSpy: MockedObject<CsrfService>;
	let routerSpy: MockedObject<Router>;
	let notificationSpy: MockedObject<NotificationService>;
	let crossTabSyncSpy: MockedObject<CrossTabSyncService>;
	let crossTabMessages$: Subject<AuthSyncMessage>;

	// Token JWT válido de teste (expira em 1 hora)
	const createValidToken = (roles: Role[] = [Role.USER]) => {
		const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
		const payload = btoa(
			JSON.stringify({
				email: 'test@example.com',
				sub: 'user-123',
				roles: roles,
				iss: 'gatuno',
				iat: Math.floor(Date.now() / 1000),
				exp: Math.floor(Date.now() / 1000) + 3600, // 1 hora
			}),
		);
		const signature = btoa('fake-signature');
		return `${header}.${payload}.${signature}`;
	};

	// Token JWT expirado
	const createExpiredToken = () => {
		const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
		const payload = btoa(
			JSON.stringify({
				email: 'test@example.com',
				sub: 'user-123',
				roles: [Role.USER],
				iss: 'gatuno',
				iat: Math.floor(Date.now() / 1000) - 7200,
				exp: Math.floor(Date.now() / 1000) - 3600, // Expirou há 1 hora
			}),
		);
		const signature = btoa('fake-signature');
		return `${header}.${payload}.${signature}`;
	};

	// Token JWT que expira em 30 segundos (dentro da margem de 60s)
	const createExpiringSoonToken = () => {
		const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
		const payload = btoa(
			JSON.stringify({
				email: 'test@example.com',
				sub: 'user-123',
				roles: [Role.USER],
				iss: 'gatuno',
				iat: Math.floor(Date.now() / 1000),
				exp: Math.floor(Date.now() / 1000) + 30, // Expirará em 30 segundos
			}),
		);
		const signature = btoa('fake-signature');
		return `${header}.${payload}.${signature}`;
	};

	beforeEach(() => {
		crossTabMessages$ = new Subject<AuthSyncMessage>();

		cookieServiceSpy = {
			get: vi.fn().mockName('CookieService.get'),
			set: vi.fn().mockName('CookieService.set'),
			delete: vi.fn().mockName('CookieService.delete'),
		} as unknown as MockedObject<CookieService>;
		csrfServiceSpy = {
			setToken: vi.fn().mockName('CsrfService.setToken'),
			clear: vi.fn().mockName('CsrfService.clear'),
		} as unknown as MockedObject<CsrfService>;
		// Define o getter csrfToken
		Object.defineProperty(csrfServiceSpy, 'csrfToken', {
			get: () => 'csrf-token',
			configurable: true,
		});

		routerSpy = {
			navigate: vi.fn().mockName('Router.navigate'),
		} as unknown as MockedObject<Router>;
		notificationSpy = {
			show: vi.fn().mockName('NotificationService.show'),
		} as unknown as MockedObject<NotificationService>;
		crossTabSyncSpy = {
			notifyTokenUpdate: vi
				.fn()
				.mockName('CrossTabSyncService.notifyTokenUpdate'),
			notifyTokenRemove: vi
				.fn()
				.mockName('CrossTabSyncService.notifyTokenRemove'),
			messages$: crossTabMessages$.asObservable(),
		} as unknown as MockedObject<CrossTabSyncService>;

		// Configuração padrão: sem token inicial
		cookieServiceSpy.get.mockReturnValue(null);

		// Mock localStorage
		const store: Record<string, string> = {
			'gatuno-csrf-token': 'csrf-token',
		};
		vi.spyOn(localStorage, 'getItem').mockImplementation(
			(key) => store[key] || null,
		);
		vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
			store[key] = value;
		});
		vi.spyOn(localStorage, 'removeItem').mockImplementation((key) => {
			delete store[key];
		});

		TestBed.configureTestingModule({
			providers: [
				UserTokenService,
				provideHttpClient(
					withXhr(),
					withInterceptors([HttpClientRequestInterceptor]),
				),
				provideHttpClientTesting(),
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{ provide: CookieService, useValue: cookieServiceSpy },
				{ provide: CsrfService, useValue: csrfServiceSpy },
				{ provide: Router, useValue: routerSpy },
				{ provide: NotificationService, useValue: notificationSpy },
				{ provide: CrossTabSyncService, useValue: crossTabSyncSpy },
				{
					provide: RefreshLockService,
					useValue: { run: <T>(task: () => T) => task() },
				},
			],
		});

		service = TestBed.inject(UserTokenService);
		httpMock = TestBed.inject(HttpTestingController);
	});

	afterEach(async () => {
		// Cancela requisições pendentes
		for (const req of httpMock.match(() => true)) {
			req.flush(null);
		}
		httpMock.verify();
		crossTabMessages$.complete();
	});

	describe('inicialização', () => {
		it('deve criar o serviço', () => {
			expect(service).toBeTruthy();
		});

		it('deve ler token do cookie na inicialização', () => {
			expect(cookieServiceSpy.get).toHaveBeenCalledWith(
				'accessToken',
				false,
			);
		});
	});

	describe('Signals computed (memoização)', () => {
		it('deve retornar null quando não há token', () => {
			expect(service.accessTokenSignal()).toBeNull();
			expect(service.hasValidAccessTokenSignal()).toBe(false);
			expect(service.isAdminSignal()).toBe(false);
		});

		it('deve decodificar JWT e retornar valores corretos', async () => {
			vi.useFakeTimers();
			const validToken = createValidToken([Role.ADMIN]);

			// Simula setTokens
			service.setTokens(validToken);

			// Cancela requisições de auto-refresh
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: validToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);

			// Múltiplas leituras devem retornar valores corretos
			expect(service.isAdminSignal()).toBe(true);
			expect(service.hasValidAccessTokenSignal()).toBe(true);
			expect(service.emailSignal()).toBe('test@example.com');
		});

		it('deve atualizar computed quando token muda', async () => {
			vi.useFakeTimers();
			const userToken = createValidToken([Role.USER]);
			const adminToken = createValidToken([Role.ADMIN]);

			service.setTokens(userToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: userToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);
			expect(service.isAdminSignal()).toBe(false);

			service.setTokens(adminToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: adminToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);
			expect(service.isAdminSignal()).toBe(true);
		});

		it('deve retornar authHeaderSignal pré-formatado', async () => {
			vi.useFakeTimers();
			const validToken = createValidToken();

			service.setTokens(validToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: validToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);

			const authHeader = service.authHeaderSignal();
			expect(authHeader).toBe(`Bearer ${validToken}`);
		});

		it('deve retornar null em authHeaderSignal quando não há token', () => {
			expect(service.authHeaderSignal()).toBeNull();
		});
	});

	describe('setTokens e removeTokens', () => {
		it('deve salvar token de acesso no cookie e signal', async () => {
			vi.useFakeTimers();
			const accessToken = createValidToken();

			service.setTokens(accessToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken });
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(cookieServiceSpy.set).toHaveBeenCalledWith(
				'accessToken',
				accessToken,
				false,
			);
			expect(service.accessTokenSignal()).toBe(accessToken);
		});

		it('deve notificar outras abas ao definir tokens', async () => {
			vi.useFakeTimers();
			const accessToken = createValidToken();

			service.setTokens(accessToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(crossTabSyncSpy.notifyTokenUpdate).toHaveBeenCalledWith(
				accessToken,
				undefined,
			);
		});

		it('deve remover tokens e limpar signal', async () => {
			vi.useFakeTimers();
			const accessToken = createValidToken();
			service.setTokens(accessToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			service.removeTokens();
			await vi.advanceTimersByTimeAsync(0);

			expect(cookieServiceSpy.delete).toHaveBeenCalledWith(
				'accessToken',
				false,
			);
			expect(service.accessTokenSignal()).toBeNull();
		});

		it('deve notificar outras abas ao remover tokens', async () => {
			vi.useFakeTimers();
			service.removeTokens();
			await vi.advanceTimersByTimeAsync(0);

			expect(crossTabSyncSpy.notifyTokenRemove).toHaveBeenCalled();
		});

		it('deve mostrar notificação quando notifyUser=true', async () => {
			vi.useFakeTimers();
			service.removeTokens(true);
			await vi.advanceTimersByTimeAsync(0);

			expect(notificationSpy.show).toHaveBeenCalledWith(
				expect.stringContaining('sessão expirou'),
				'warning',
			);
			expect(routerSpy.navigate).toHaveBeenCalledWith(
				['/auth/login'],
				expect.objectContaining({
					queryParams: expect.objectContaining({
						sessionExpired: 'true',
					}),
				}),
			);
		});
	});

	describe('sincronização entre abas (CrossTabSync)', () => {
		it('deve atualizar token quando outra aba envia TOKEN_UPDATE', async () => {
			vi.useFakeTimers();
			const newToken = createValidToken([Role.ADMIN]);

			crossTabMessages$.next({
				type: 'TOKEN_UPDATE',
				accessToken: newToken,
				timestamp: Date.now(),
			});

			// O scheduleAutoRefresh pode disparar requisição
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: newToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(service.accessTokenSignal()).toBe(newToken);
			expect(service.isAdminSignal()).toBe(true);
		});

		it('deve limpar token quando outra aba envia TOKEN_REMOVE', async () => {
			vi.useFakeTimers();
			const accessToken = createValidToken();
			service.setTokens(accessToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(service.accessTokenSignal()).toBe(accessToken);

			crossTabMessages$.next({
				type: 'TOKEN_REMOVE',
				accessToken: null,
				timestamp: Date.now(),
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(service.accessTokenSignal()).toBeNull();
		});

		it('não deve mostrar notificação ao receber mensagem de outra aba', async () => {
			vi.useFakeTimers();
			crossTabMessages$.next({
				type: 'TOKEN_REMOVE',
				accessToken: null,
				timestamp: Date.now(),
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(notificationSpy.show).not.toHaveBeenCalled();
		});
	});

	describe('validação de token', () => {
		it('deve identificar token válido', async () => {
			vi.useFakeTimers();
			const validToken = createValidToken();
			service.setTokens(validToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: validToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(service.hasValidAccessToken).toBe(true);
			expect(service.hasValidAccessTokenSignal()).toBe(true);
		});

		it('deve identificar token expirado', async () => {
			vi.useFakeTimers();
			const expiredToken = createExpiredToken();

			// Força atualização do signal interno
			(service as any)._accessToken.set(expiredToken);
			await vi.advanceTimersByTimeAsync(0);

			expect(service.hasValidAccessTokenSignal()).toBe(false);
		});

		it('deve retornar false para token inválido/malformado', async () => {
			vi.useFakeTimers();
			(service as any)._accessToken.set('token-invalido');
			await vi.advanceTimersByTimeAsync(0);

			expect(service.hasValidAccessTokenSignal()).toBe(false);
			expect(service.isAdminSignal()).toBe(false);
		});
	});

	describe('roles e informações do usuário', () => {
		it('deve retornar roles do usuário', async () => {
			vi.useFakeTimers();
			const token = createValidToken([Role.USER, Role.ADMIN]);
			service.setTokens(token);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken: token, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			const roles = service.rolesSignal();
			expect(roles).toContain(Role.USER);
			expect(roles).toContain(Role.ADMIN);
		});

		it('deve identificar admin corretamente', async () => {
			vi.useFakeTimers();
			const adminToken = createValidToken([Role.ADMIN]);
			const userToken = createValidToken([Role.USER]);

			service.setTokens(adminToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: adminToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);
			expect(service.isAdmin).toBe(true);
			expect(service.isAdminSignal()).toBe(true);

			service.setTokens(userToken);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({
					accessToken: userToken,
					refreshToken: 'refresh',
				});
			}
			await vi.advanceTimersByTimeAsync(0);
			expect(service.isAdmin).toBe(false);
			expect(service.isAdminSignal()).toBe(false);
		});

		it('deve retornar email do usuário', async () => {
			vi.useFakeTimers();
			const token = createValidToken();
			service.setTokens(token);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken: token, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(service.emailSignal()).toBe('test@example.com');
		});

		it('deve retornar ID do usuário', async () => {
			vi.useFakeTimers();
			const token = createValidToken();
			service.setTokens(token);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken: token, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(service.userIdSignal()).toBe('user-123');
		});
	});

	describe('refreshTokens', () => {
		it('deve fazer refresh e atualizar tokens', async () => {
			vi.useFakeTimers();
			const newAccessToken = createValidToken([Role.ADMIN]);

			service.refreshTokens().subscribe();
			await vi.advanceTimersByTimeAsync(0);

			const req = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(req.request.method).toBe('POST');
			expect(req.request.headers.get('x-csrf-token')).toBe('csrf-token');

			req.flush({
				accessToken: newAccessToken,
				csrfToken: 'new-csrf-token',
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(cookieServiceSpy.set).toHaveBeenCalledWith(
				'accessToken',
				newAccessToken,
				false,
			);
			expect(csrfServiceSpy.setToken).toHaveBeenCalledWith(
				'new-csrf-token',
			);
		});

		it('deve compartilhar observable para chamadas simultâneas (shareReplay)', async () => {
			vi.useFakeTimers();
			const newAccessToken = createValidToken();
			let callCount = 0;

			// Múltiplas chamadas simultâneas
			service.refreshTokens().subscribe(() => callCount++);
			service.refreshTokens().subscribe(() => callCount++);
			service.refreshTokens().subscribe(() => callCount++);
			await vi.advanceTimersByTimeAsync(0);

			// Apenas UMA requisição HTTP
			const requests = httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(requests.length).toBe(1);

			requests[0].flush({
				accessToken: newAccessToken,
				refreshToken: 'refresh',
				csrfToken: 'new-csrf',
			});
			await vi.advanceTimersByTimeAsync(0);

			// Todos os subscribers recebem o resultado
			expect(callCount).toBe(3);
		});

		it('deve falhar sem fazer requisição quando csrfToken não estiver disponível', async () => {
			vi.useFakeTimers();
			Object.defineProperty(csrfServiceSpy, 'csrfToken', {
				get: () => null,
				configurable: true,
			});
			let capturedError: Error | undefined;

			service.refreshTokens().subscribe({
				next: () =>
					expect.fail('não deveria emitir sucesso sem csrfToken'),
				error: (error: Error) => {
					capturedError = error;
				},
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			expect(capturedError?.message).toContain(
				'Token CSRF não encontrado',
			);
		});

		it('deve tentar refresh imediato se o token expirar em menos que a margem (60s)', async () => {
			vi.useFakeTimers();
			const soonExpiringToken = createExpiringSoonToken();

			service.setTokens(soonExpiringToken);
			await vi.advanceTimersByTimeAsync(5000); // Aguarda o delay de segurança de 5s para refresh de emergência

			const requests = httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(requests.length).toBe(1);

			requests[0].flush({
				accessToken: createValidToken(),
				csrfToken: 'new-csrf',
			});
			await vi.advanceTimersByTimeAsync(0);
		});

		it('deve tentar refresh novamente se o token recebido pelo próprio refresh ainda estiver na margem (loop protection)', async () => {
			vi.useFakeTimers();
			const shortToken = createExpiringSoonToken();

			// 1. Inicia um refresh manual
			service.refreshTokens().subscribe();
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);

			// 2. O servidor responde com um token que AINDA está na margem (< 60s)
			// Isso vai disparar setTokens -> scheduleAutoRefresh -> refreshTokens novamente
			req1.flush({ accessToken: shortToken, csrfToken: 'csrf-1' });
			await vi.advanceTimersByTimeAsync(5000); // Aguarda o delay de segurança

			// 3. Devido ao bug, a segunda chamada de refreshTokens pode ter retornado o mesmo observable
			// que estava terminando. Precisamos verificar se uma SEGUNDA requisição HTTP foi feita.
			const req2 = httpMock.match((r) => r.url.endsWith('/auth/refresh'));
			expect(
				req2.length,
				'Deveria ter disparado uma segunda requisição para tentar obter um token longo',
			).toBe(1);

			if (req2.length > 0) {
				req2[0].flush({
					accessToken: createValidToken(),
					csrfToken: 'csrf-2',
				});
			}

			await vi.advanceTimersByTimeAsync(0);
		});
	});

	describe('getters legados (compatibilidade)', () => {
		it('deve retornar accessToken via getter', async () => {
			vi.useFakeTimers();
			const token = createValidToken();
			service.setTokens(token);
			for (const req of httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			)) {
				req.flush({ accessToken: token, refreshToken: 'refresh' });
			}
			await vi.advanceTimersByTimeAsync(0);

			// Getter usa o signal internamente
			expect(service.accessToken).toBe(token);
		});

		it('deve manter getter refreshToken nulo no cliente web', () => {
			expect(service.refreshToken).toBeNull();
		});
	});

	describe('Regressão: Correções do Token Refresh', () => {
		beforeEach(() => {
			localStorage.clear();
		});

		afterEach(() => {
			localStorage.clear();
		});

		it('deve manter o refreshObservable ativo mesmo se um subscriber cancelar cedo (finalize order)', async () => {
			vi.useFakeTimers();
			const newAccessToken = createValidToken();

			// Primeiro subscriber cancela cedo
			const sub1 = service.refreshTokens().subscribe();
			sub1.unsubscribe();

			// Segundo subscriber entra logo em seguida
			let result: any;
			service.refreshTokens().subscribe((res) => (result = res));
			await vi.advanceTimersByTimeAsync(0);

			// Deve haver apenas UMA requisição, provando que o primeiro unsubscribe não limpou o cache prematuramente
			const requests = httpMock.match((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(requests.length).toBe(1);

			requests[0].flush({
				accessToken: newAccessToken,
				csrfToken: 'new-csrf',
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(result.accessToken).toBe(newAccessToken);
		});
	});

	describe('Tratamento de erros de refresh (api#170)', () => {
		beforeEach(() => {
			localStorage.clear();
		});

		afterEach(() => {
			localStorage.clear();
		});

		it('409 REFRESH_IN_PROGRESS deve aguardar Retry-After (limitado a 5s) e tentar novamente 1 vez', async () => {
			vi.useFakeTimers();
			const newToken = createValidToken();
			let result:
				| {
						accessToken: string;
				  }
				| undefined;

			service.refreshTokens().subscribe((res) => (result = res));
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{
					status: 409,
					statusText: 'Conflict',
					headers: { 'Retry-After': '10' },
				},
			);

			// Retry-After 10s é limitado a 5s: aos 4999ms ainda não houve retry
			await vi.advanceTimersByTimeAsync(4999);
			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);

			await vi.advanceTimersByTimeAsync(1);
			const req2 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req2.flush({ accessToken: newToken, csrfToken: 'csrf-2' });
			await vi.advanceTimersByTimeAsync(0);

			expect(result?.accessToken).toBe(newToken);
			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});

		it('409 REFRESH_IN_PROGRESS deve usar token recebido via CrossTabSync durante a espera sem enviar novo POST /auth/refresh', async () => {
			vi.useFakeTimers();
			const initialToken = createValidToken([Role.USER]);
			const syncedToken = createValidToken([Role.ADMIN]);
			service.setTokens(initialToken);

			let result:
				| {
						accessToken: string;
				  }
				| undefined;
			service.refreshTokens().subscribe((res) => (result = res));
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{
					status: 409,
					statusText: 'Conflict',
					headers: { 'Retry-After': '2' },
				},
			);

			// Outra aba conclui o refresh durante o Retry-After
			await vi.advanceTimersByTimeAsync(1000);
			crossTabMessages$.next({
				type: 'TOKEN_UPDATE',
				accessToken: syncedToken,
				csrfToken: 'synced-csrf',
				timestamp: Date.now(),
			});

			await vi.advanceTimersByTimeAsync(1000);
			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			expect(result?.accessToken).toBe(syncedToken);
		});

		it('409 REFRESH_IN_PROGRESS esgotado após 1 retry deve propagar erro sem deslogar', async () => {
			vi.useFakeTimers();
			const initialToken = createValidToken();
			service.setTokens(initialToken);
			let capturedStatus: number | undefined;

			service.refreshTokens().subscribe({
				error: (err) => {
					capturedStatus = err.status;
				},
			});
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{
					status: 409,
					statusText: 'Conflict',
					headers: { 'Retry-After': '1' },
				},
			);

			await vi.advanceTimersByTimeAsync(1000);
			const req2 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req2.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{ status: 409, statusText: 'Conflict' },
			);
			await vi.advanceTimersByTimeAsync(0);

			expect(capturedStatus).toBe(409);
			expect(service.accessToken).toBe(initialToken);
			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});

		it('409 REFRESH_IN_PROGRESS deve abortar retry se outra aba enviar TOKEN_REMOVE durante Retry-After', async () => {
			vi.useFakeTimers();
			const initialToken = createValidToken();
			service.setTokens(initialToken);
			let capturedError: unknown;

			service.refreshTokens().subscribe({
				error: (err) => {
					capturedError = err;
				},
			});
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{
					status: 409,
					statusText: 'Conflict',
					headers: { 'Retry-After': '1' },
				},
			);

			// Outra aba encerra a sessão durante o timer de Retry-After
			crossTabMessages$.next({
				type: 'TOKEN_REMOVE',
				timestamp: Date.now(),
			});
			await vi.advanceTimersByTimeAsync(1000);

			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			expect(capturedError).toBeInstanceOf(Error);
			expect(isDeadSessionRefreshError(capturedError)).toBe(false);
			expect(service.hasValidRefreshToken).toBe(false);
			expect(service.accessToken).toBeNull();
		});

		it('403 CSRF_TOKEN_INVALID deve reler csrfToken e tentar novamente 1 vez', async () => {
			vi.useFakeTimers();
			let currentCsrf = 'stale-csrf';
			Object.defineProperty(csrfServiceSpy, 'csrfToken', {
				get: () => currentCsrf,
				configurable: true,
			});

			const newToken = createValidToken();
			let result:
				| {
						accessToken: string;
				  }
				| undefined;
			service.refreshTokens().subscribe((res) => (result = res));
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(req1.request.headers.get('x-csrf-token')).toBe('stale-csrf');

			currentCsrf = 'fresh-csrf';
			req1.flush(
				{ code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
				{ status: 403, statusText: 'Forbidden' },
			);

			const req2 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			expect(req2.request.headers.get('x-csrf-token')).toBe('fresh-csrf');
			req2.flush({ accessToken: newToken, csrfToken: 'csrf-after' });
			await vi.advanceTimersByTimeAsync(0);

			expect(result?.accessToken).toBe(newToken);
			expect(notificationSpy.show).not.toHaveBeenCalled();
			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});

		it('403 CSRF_TOKEN_INVALID esgotado deve exibir warning sem deslogar', async () => {
			vi.useFakeTimers();
			const token = createValidToken();
			service.setTokens(token);
			let capturedStatus: number | undefined;

			service.refreshTokens().subscribe({
				error: (err) => {
					capturedStatus = err.status;
				},
			});
			await vi.advanceTimersByTimeAsync(0);

			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush(
				{ code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
				{ status: 403, statusText: 'Forbidden' },
			);

			const req2 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req2.flush(
				{ code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
				{ status: 403, statusText: 'Forbidden' },
			);
			await vi.advanceTimersByTimeAsync(0);

			expect(capturedStatus).toBe(403);
			expect(notificationSpy.show).toHaveBeenCalledWith(
				expect.any(String),
				'warning',
			);
			expect(service.accessToken).toBe(token);
			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});

		it('auto-refresh deve deslogar apenas em 401 (todos os códigos de sessão morta)', async () => {
			vi.useFakeTimers();
			const deadCodes = [
				REFRESH_ERROR_CODES.REFRESH_TOKEN_MISSING,
				REFRESH_ERROR_CODES.REFRESH_TOKEN_INVALID,
				REFRESH_ERROR_CODES.REFRESH_SESSION_NOT_FOUND,
				REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED,
				REFRESH_ERROR_CODES.REFRESH_USER_NOT_FOUND,
			];

			for (const code of deadCodes) {
				routerSpy.navigate.mockClear();
				const soonToken = createExpiringSoonToken();
				service.setTokens(soonToken);
				await vi.advanceTimersByTimeAsync(5000);

				const req = httpMock.expectOne((r) =>
					r.url.endsWith('/auth/refresh'),
				);
				req.flush(
					{ code },
					{ status: 401, statusText: 'Unauthorized' },
				);
				await vi.advanceTimersByTimeAsync(0);

				expect(
					service.accessToken,
					`401 ${code} should clear accessToken`,
				).toBeNull();
				expect(
					routerSpy.navigate,
					`401 ${code} should navigate to login`,
				).toHaveBeenCalledWith(
					['/auth/login'],
					expect.objectContaining({
						queryParams: expect.objectContaining({
							sessionExpired: 'true',
						}),
					}),
				);
			}
		});

		it('auto-refresh deve manter sessão e reagendar com backoff exponencial completo (30s, 60s, 120s, 240s, 300s cap) em erros 0 e 500', async () => {
			vi.useFakeTimers();
			const soonToken = createExpiringSoonToken();
			service.setTokens(soonToken);

			// Disparo inicial em 5s
			await vi.advanceTimersByTimeAsync(5000);
			const req1 = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req1.flush('Server Error', {
				status: 500,
				statusText: 'Server Error',
			});

			expect(service.accessToken).toBe(soonToken);
			expect(routerSpy.navigate).not.toHaveBeenCalled();

			const expectedDelays = [
				30000, 60000, 120000, 240000, 300000, 300000,
			];
			for (let i = 0; i < expectedDelays.length; i++) {
				const delay = expectedDelays[i];
				await vi.advanceTimersByTimeAsync(delay - 1);
				expect(
					httpMock.match((r) => r.url.endsWith('/auth/refresh'))
						.length,
					`should not fire before ${delay}ms (step ${i + 1})`,
				).toBe(0);
				await vi.advanceTimersByTimeAsync(1);
				const req = httpMock.expectOne((r) =>
					r.url.endsWith('/auth/refresh'),
				);
				if (i < expectedDelays.length - 1) {
					if (i % 2 === 0) {
						req.error(new ProgressEvent('error')); // status 0
					} else {
						req.flush('Server Error', {
							status: 500,
							statusText: 'Server Error',
						});
					}
					expect(service.accessToken).toBe(soonToken);
					expect(routerSpy.navigate).not.toHaveBeenCalled();
				} else {
					req.flush({
						accessToken: createValidToken(),
						csrfToken: 'ok',
					});
				}
			}

			await vi.advanceTimersByTimeAsync(0);

			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});

		it('auto-refresh deve aplicar backoff após 403/409 esgotados e não repetir toast de CSRF em cada ciclo', async () => {
			vi.useFakeTimers();
			const soonToken = createExpiringSoonToken();
			service.setTokens(soonToken);

			// Disparo inicial em 5s -> 403 CSRF_TOKEN_INVALID (1 retry imediato = 2 requests)
			await vi.advanceTimersByTimeAsync(5000);
			for (let attempt = 0; attempt < 2; attempt++) {
				const req = httpMock.expectOne((r) =>
					r.url.endsWith('/auth/refresh'),
				);
				req.flush(
					{ code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
					{ status: 403, statusText: 'Forbidden' },
				);
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(notificationSpy.show).toHaveBeenCalledTimes(1);
			expect(service.accessToken).toBe(soonToken);

			// Backoff 1: 30s -> 403 novamente (não deve repetir toast)
			await vi.advanceTimersByTimeAsync(29999);
			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			await vi.advanceTimersByTimeAsync(1);
			for (let attempt = 0; attempt < 2; attempt++) {
				const req = httpMock.expectOne((r) =>
					r.url.endsWith('/auth/refresh'),
				);
				req.flush(
					{ code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
					{ status: 403, statusText: 'Forbidden' },
				);
			}
			await vi.advanceTimersByTimeAsync(0);

			expect(notificationSpy.show).toHaveBeenCalledTimes(1);

			// Backoff 2: 60s -> 409 REFRESH_IN_PROGRESS esgotado (1 retry após 1s)
			await vi.advanceTimersByTimeAsync(59999);
			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			await vi.advanceTimersByTimeAsync(1);
			const req409a = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req409a.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{
					status: 409,
					statusText: 'Conflict',
					headers: { 'Retry-After': '1' },
				},
			);
			await vi.advanceTimersByTimeAsync(1000);
			const req409b = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			req409b.flush(
				{ code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
				{ status: 409, statusText: 'Conflict' },
			);
			await vi.advanceTimersByTimeAsync(0);

			// Backoff 3: 120s -> sucesso reseta o streak
			await vi.advanceTimersByTimeAsync(119999);
			expect(
				httpMock.match((r) => r.url.endsWith('/auth/refresh')).length,
			).toBe(0);
			await vi.advanceTimersByTimeAsync(1);
			const reqOk = httpMock.expectOne((r) =>
				r.url.endsWith('/auth/refresh'),
			);
			reqOk.flush({ accessToken: createValidToken(), csrfToken: 'ok' });
			await vi.advanceTimersByTimeAsync(0);

			expect(notificationSpy.show).toHaveBeenCalledTimes(1);
			expect(routerSpy.navigate).not.toHaveBeenCalled();
		});
	});
});
