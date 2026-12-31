import {
	HttpClient,
	HttpErrorResponse,
	provideHttpClient,
	withInterceptors,
	withXhr,
} from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthQueueService } from '@core/services/auth/auth-queue.service';
import { REFRESH_ERROR_CODES } from '@core/services/auth/refresh-error.util';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { Subject as RxSubject } from 'rxjs';
import type { MockedObject } from 'vitest';
import { httpClientResponseInterceptor } from './http-client-response.interceptor';

describe('httpClientResponseInterceptor', () => {
	let httpClient: HttpClient;
	let httpMock: HttpTestingController;
	let tokenServiceSpy: MockedObject<UserTokenService>;
	let authQueue: AuthQueueService;
	let refreshSubject: RxSubject<{
		accessToken: string;
	}>;

	beforeEach(() => {
		refreshSubject = new RxSubject<{
			accessToken: string;
		}>();
		tokenServiceSpy = {
			refreshTokens: vi.fn().mockName('UserTokenService.refreshTokens'),
			removeTokens: vi.fn().mockName('UserTokenService.removeTokens'),
			hasValidRefreshToken: true,
		} as unknown as MockedObject<UserTokenService>;

		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(
					withXhr(),
					withInterceptors([httpClientResponseInterceptor]),
				),
				provideHttpClientTesting(),
				{ provide: UserTokenService, useValue: tokenServiceSpy },
				AuthQueueService,
			],
		});

		httpClient = TestBed.inject(HttpClient);
		httpMock = TestBed.inject(HttpTestingController);
		authQueue = TestBed.inject(AuthQueueService);
	});

	afterEach(() => {
		httpMock.verify();
		authQueue.reset();
	});

	it('não deve renovar o token por um 401 do logout, que já segura a vez do refresh', () => {
		const errorSpy = vi.fn().mockName('error');
		httpClient.get('/auth/logout').subscribe({ error: errorSpy });

		httpMock
			.expectOne('/auth/logout')
			.flush({}, { status: 401, statusText: 'Unauthorized' });

		expect(tokenServiceSpy.refreshTokens).not.toHaveBeenCalled();
		expect(errorSpy).toHaveBeenCalledTimes(1);
	});

	it('deve permitir requisições normais passarem', () => {
		httpClient.get('/data').subscribe((response) => {
			expect(response).toEqual({ data: 'ok' });
		});

		const req = httpMock.expectOne('/data');
		req.flush({ data: 'ok' });
	});

	it('deve interceptar erro 401 e iniciar processo de refresh se houver intenção de sessão', () => {
		tokenServiceSpy.refreshTokens.mockReturnValue(
			refreshSubject.asObservable(),
		);

		httpClient.get('/protected').subscribe((response) => {
			expect(response).toEqual({ data: 'recovered' });
		});

		const req = httpMock.expectOne('/protected');
		req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		expect(tokenServiceSpy.refreshTokens).toHaveBeenCalled();

		refreshSubject.next({ accessToken: 'new-token' });

		const retryReq = httpMock.expectOne('/protected');
		expect(retryReq.request.headers.get('Authorization')).toBe(
			'Bearer new-token',
		);
		retryReq.flush({ data: 'recovered' });
	});

	it('deve informar ao refresh qual token foi recusado, para não trocar um que já é novo', () => {
		tokenServiceSpy.refreshTokens.mockReturnValue(
			refreshSubject.asObservable(),
		);

		httpClient
			.get('/protected', {
				headers: { Authorization: 'Bearer sent-token' },
			})
			.subscribe();
		httpMock
			.expectOne('/protected')
			.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		expect(tokenServiceSpy.refreshTokens).toHaveBeenCalledTimes(1);

		expect(tokenServiceSpy.refreshTokens).toHaveBeenCalledWith(
			'sent-token',
		);
	});

	it('NÃO deve tentar refresh em erro 401 se NÃO houver intenção de sessão (Guest)', () => {
		Object.defineProperty(tokenServiceSpy, 'hasValidRefreshToken', {
			get: () => false,
		});

		httpClient.get('/books').subscribe({
			error: (err) => {
				expect(err.status).toBe(401);
			},
		});

		const req = httpMock.expectOne('/books');
		req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		expect(tokenServiceSpy.refreshTokens).not.toHaveBeenCalled();
	});

	it('deve enfileirar requisições enquanto o refresh está em andamento', () => {
		tokenServiceSpy.refreshTokens.mockReturnValue(
			refreshSubject.asObservable(),
		);

		httpClient.get('/api/1').subscribe();
		httpClient.get('/api/2').subscribe();

		const req1 = httpMock.expectOne('/api/1');
		const req2 = httpMock.expectOne('/api/2');

		req1.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
		req2.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		expect(tokenServiceSpy.refreshTokens).toHaveBeenCalledTimes(1);

		refreshSubject.next({ accessToken: 'new-token' });

		const retry1 = httpMock.expectOne('/api/1');
		const retry2 = httpMock.expectOne('/api/2');

		expect(retry1.request.headers.get('Authorization')).toBe(
			'Bearer new-token',
		);
		expect(retry2.request.headers.get('Authorization')).toBe(
			'Bearer new-token',
		);

		retry1.flush({ ok: 1 });
		retry2.flush({ ok: 2 });
	});

	it('deve limpar tokens e deslogar se o refresh falhar com 401 para qualquer código de sessão morta', () => {
		const deadCodes = [
			REFRESH_ERROR_CODES.REFRESH_TOKEN_MISSING,
			REFRESH_ERROR_CODES.REFRESH_TOKEN_INVALID,
			REFRESH_ERROR_CODES.REFRESH_SESSION_NOT_FOUND,
			REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED,
			REFRESH_ERROR_CODES.REFRESH_USER_NOT_FOUND,
		];

		for (const code of deadCodes) {
			tokenServiceSpy.removeTokens.mockClear();
			authQueue.reset();
			const subject = new RxSubject<{
				accessToken: string;
			}>();
			tokenServiceSpy.refreshTokens.mockReturnValue(
				subject.asObservable(),
			);

			httpClient.get('/protected').subscribe({
				error: (err) => {
					expect(err.status).toBe(401);
				},
			});

			const req = httpMock.expectOne('/protected');
			req.flush('Unauthorized', {
				status: 401,
				statusText: 'Unauthorized',
			});

			subject.error(
				new HttpErrorResponse({
					status: 401,
					statusText: 'Unauthorized',
					error: { code },
				}),
			);

			expect(
				tokenServiceSpy.removeTokens,
				`401 with ${code} should sign out`,
			).toHaveBeenCalledWith(true);
		}
	});

	it('NÃO deve deslogar se o refresh falhar com 403 CSRF_TOKEN_INVALID, 409 REFRESH_IN_PROGRESS, erro 0 ou 500', () => {
		const nonFatalErrors = [
			new HttpErrorResponse({
				status: 403,
				statusText: 'Forbidden',
				error: { code: REFRESH_ERROR_CODES.CSRF_TOKEN_INVALID },
			}),
			new HttpErrorResponse({
				status: 409,
				statusText: 'Conflict',
				error: { code: REFRESH_ERROR_CODES.REFRESH_IN_PROGRESS },
			}),
			new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' }),
			new HttpErrorResponse({ status: 500, statusText: 'Server Error' }),
		];

		for (const refreshError of nonFatalErrors) {
			tokenServiceSpy.removeTokens.mockClear();
			authQueue.reset();
			const subject = new RxSubject<{
				accessToken: string;
			}>();
			tokenServiceSpy.refreshTokens.mockReturnValue(
				subject.asObservable(),
			);

			httpClient.get('/protected').subscribe({
				error: (err) => {
					expect(err.status).toBe(refreshError.status);
				},
			});

			const req = httpMock.expectOne('/protected');
			req.flush('Unauthorized', {
				status: 401,
				statusText: 'Unauthorized',
			});

			subject.error(refreshError);

			expect(
				tokenServiceSpy.removeTokens,
				`status ${refreshError.status} should NOT sign out`,
			).not.toHaveBeenCalled();
		}
	});

	it('deve ignorar erro 401 em URLs de autenticação (evitar loop)', () => {
		httpClient.post('/auth/signin', {}).subscribe({
			error: (err) => {
				expect(err.status).toBe(401);
			},
		});

		const req = httpMock.expectOne('/auth/signin');
		req.flush('Invalid credentials', {
			status: 401,
			statusText: 'Unauthorized',
		});

		expect(tokenServiceSpy.refreshTokens).not.toHaveBeenCalled();
	});

	it('deve falhar requisições na fila se o refresh falhar', () => {
		tokenServiceSpy.refreshTokens.mockReturnValue(
			refreshSubject.asObservable(),
		);

		// Inicia primeira requisição que dispara refresh
		httpClient.get('/api/1').subscribe({ error: () => {} });
		const req1 = httpMock.expectOne('/api/1');
		req1.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		// Inicia segunda requisição que entra na fila
		httpClient.get('/api/2').subscribe({
			error: (err) => {
				// O erro pode ser o erro do refresh ou o erro customizado dependendo da ordem
				// O importante é que a requisição FALHE
				expect(err).toBeDefined();
			},
		});
		const req2 = httpMock.expectOne('/api/2');
		req2.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

		refreshSubject.error(new HttpErrorResponse({ status: 401 }));

		expect(tokenServiceSpy.removeTokens).toHaveBeenCalled();
	});
});
