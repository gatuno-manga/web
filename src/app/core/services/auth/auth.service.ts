import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
	authTokensResponse,
	isAuthTokensResponse,
	loginRequest,
	loginResponse,
	registerRequest,
} from '@models/user.models';
import { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { defer, Observable, of, TimeoutError, throwError } from 'rxjs';
import { catchError, finalize, switchMap, tap, timeout } from 'rxjs/operators';
import { OngoingWorkService } from '../browser/ongoing-work.service';
import { CsrfService } from './csrf.service';
import { retryOnInvalidCsrf } from './refresh-error.util';
import { RefreshLockService } from './refresh-lock.service';
import { UserTokenService } from './user-token.service';

@Injectable({
	providedIn: 'root',
})
export class AuthService {
	private readonly http = inject(HttpClient);
	private readonly userTokenService = inject(UserTokenService);
	private readonly csrfService = inject(CsrfService);
	private readonly refreshLock = inject(RefreshLockService);
	private readonly ongoingWork = inject(OngoingWorkService);

	private readonly LOGOUT_STEP_LIMIT_MS = 5_000;

	login(payload: loginRequest) {
		return this.http
			.post<loginResponse>('/auth/signin', payload, {
				observe: 'response',
				withCredentials: true,
			})
			.pipe(
				tap((response) => {
					const body = response.body;
					if (body && isAuthTokensResponse(body)) {
						this.userTokenService.setTokens(
							body.accessToken,
							body.csrfToken,
						);
					}
				}),
			);
	}

	verifyMfaLogin(mfaToken: string, code: string) {
		return this.http
			.post<authTokensResponse>(
				'/auth/mfa/verify-login',
				{ mfaToken, code },
				{ observe: 'response', withCredentials: true },
			)
			.pipe(
				tap((response) => {
					const body = response.body;
					if (body && isAuthTokensResponse(body)) {
						this.userTokenService.setTokens(
							body.accessToken,
							body.csrfToken,
						);
					}
				}),
			);
	}

	logout(): Observable<void> {
		// Uma carga completa antes da resposta manteria a sessão neste navegador.
		return defer(() => {
			const finish = this.ongoingWork.start();
			return this.endSession().pipe(finalize(finish));
		});
	}

	private endSession(): Observable<void> {
		// Na vez do refresh: um refresh em andamento em outra aba trocaria o token
		// que o servidor acabou de encerrar por um novo, e a sessão continuaria.
		// Se a vez não chega, sai assim mesmo: o refresh que a prende é cancelado
		// quando os tokens são removidos.
		return this.endServerSessionInTurn().pipe(
			catchError((err) =>
				err instanceof HttpErrorResponse && err.status === 401
					? this.renewAndEndServerSession()
					: throwError(() => err),
			),
			catchError(() => of(undefined)),
			tap(() => {
				this.userTokenService.removeTokens(false);
			}),
		);
	}

	/** O servidor recusa o logout com o token de acesso vencido. */
	private renewAndEndServerSession(): Observable<void> {
		return this.userTokenService.refreshTokens().pipe(
			timeout(this.LOGOUT_STEP_LIMIT_MS),
			switchMap(() => this.endServerSessionInTurn()),
		);
	}

	private endServerSessionInTurn(): Observable<void> {
		return this.refreshLock
			.run(() => this.endServerSession(), this.LOGOUT_STEP_LIMIT_MS)
			.pipe(
				catchError((err) =>
					err instanceof HttpErrorResponse ||
					err instanceof TimeoutError
						? throwError(() => err)
						: this.endServerSession(),
				),
			);
	}

	private endServerSession(): Observable<void> {
		return retryOnInvalidCsrf(() =>
			this.executeLogout(this.csrfService.csrfToken?.trim() || undefined),
		).pipe(timeout(this.LOGOUT_STEP_LIMIT_MS));
	}

	private executeLogout(csrfToken?: string) {
		return this.http.get<void>('/auth/logout', {
			withCredentials: true,
			headers: csrfToken ? { 'x-csrf-token': csrfToken } : undefined,
		});
	}

	register(payload: registerRequest) {
		return this.http
			.post<authTokensResponse>('/auth/signup', payload, {
				observe: 'response',
				withCredentials: true,
			})
			.pipe(
				tap((response) => {
					const body = response.body;
					if (body && isAuthTokensResponse(body)) {
						this.userTokenService.setTokens(
							body.accessToken,
							body.csrfToken,
						);
					}
				}),
			);
	}

	beginPasskeyAuthentication(email?: string) {
		return this.http.post<
			Record<
				string,
				object | string | number | boolean | null | undefined
			>
		>('/auth/passkeys/authenticate/options', email ? { email } : {});
	}

	verifyPasskeyAuthentication(
		response: AuthenticationResponseJSON,
		email?: string,
	) {
		return this.http
			.post<loginResponse>(
				'/auth/passkeys/authenticate/verify',
				{ response, ...(email && { email }) },
				{ observe: 'response', withCredentials: true },
			)
			.pipe(
				tap((res) => {
					const body = res.body;
					if (body && isAuthTokensResponse(body)) {
						this.userTokenService.setTokens(
							body.accessToken,
							body.csrfToken,
						);
					}
				}),
			);
	}
}
