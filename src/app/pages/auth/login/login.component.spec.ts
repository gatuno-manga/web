import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { NEVER, of, Subject, throwError } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { LoginComponent } from './login.component';

const TOKENS = { accessToken: 'access', csrfToken: 'csrf' };
const CHALLENGE = { mfaRequired: true, mfaType: 'totp', mfaToken: 'challenge' };

const ok = (body: object) => of(new HttpResponse({ body })) as never;
const failure = (status: number, message = '') =>
	throwError(
		() => new HttpErrorResponse({ status, error: { message } }),
	) as never;

describe('LoginComponent', () => {
	let fixture: ComponentFixture<LoginComponent>;
	let component: LoginComponent;
	let host: HTMLElement;
	let auth: MockedObject<AuthService>;
	let navigate: Mock;

	async function create(returnUrl?: string): Promise<void> {
		auth = {
			login: vi.fn().mockName('AuthService.login'),
			verifyMfaLogin: vi.fn().mockName('AuthService.verifyMfaLogin'),
			beginPasskeyAuthentication: vi
				.fn()
				.mockName('AuthService.beginPasskeyAuthentication'),
			verifyPasskeyAuthentication: vi
				.fn()
				.mockName('AuthService.verifyPasskeyAuthentication'),
		} as unknown as MockedObject<AuthService>;
		auth.beginPasskeyAuthentication.mockReturnValue(NEVER);

		await TestBed.configureTestingModule({
			imports: [LoginComponent, SharedTestingModule],
			providers: [
				provideZonelessChangeDetection(),
				{ provide: AuthService, useValue: auth },
				{
					provide: ActivatedRoute,
					useValue: {
						snapshot: {
							queryParamMap: convertToParamMap(
								returnUrl ? { returnUrl } : {},
							),
						},
					},
				},
			],
		}).compileComponents();

		navigate = vi
			.spyOn(TestBed.inject(Router), 'navigateByUrl')
			.mockResolvedValue(true);
		fixture = TestBed.createComponent(LoginComponent);
		component = fixture.componentInstance;
		host = fixture.nativeElement;
		document.body.appendChild(host);
		await fixture.whenStable();
	}

	const field = (selector: string) =>
		host.querySelector<HTMLInputElement>(selector) as HTMLInputElement;
	const alertText = () =>
		host.querySelector('[role=alert]')?.textContent?.trim();

	async function submit(): Promise<void> {
		host.querySelector('form')?.requestSubmit();
		await fixture.whenStable();
	}

	async function fill(selector: string, value: string): Promise<void> {
		field(selector).value = value;
		field(selector).dispatchEvent(new Event('input'));
		await fixture.whenStable();
	}

	async function goToPassword(email = 'luna@exemplo.com'): Promise<void> {
		await fill('#email', email);
		await submit();
	}

	async function goToMfa(): Promise<void> {
		auth.login.mockReturnValue(ok(CHALLENGE));
		await goToPassword();
		await fill('#password', 'Certa123!');
		await submit();
	}

	afterEach(() => host.remove());

	describe('e-mail step', () => {
		beforeEach(() => create());

		it('moves on without asking the API whether the account exists', async () => {
			await goToPassword();

			expect(component.step()).toBe('password');
			expect(auth.login).not.toHaveBeenCalled();
			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledTimes(1);
			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledWith(
				undefined,
			);
			expect(document.activeElement).toBe(field('#password'));
		});

		it('refuses an address the API would refuse and points at the field', async () => {
			await goToPassword('luna@exemplo');

			expect(component.step()).toBe('email');
			expect(field('#email').getAttribute('aria-invalid')).toBe('true');
			expect(host.querySelector('#email-error')?.textContent).toContain(
				'e-mail válido',
			);
			expect(document.activeElement).toBe(field('#email'));
		});

		it('names the fields for password managers and passkey autofill', async () => {
			expect(field('#email').autocomplete).toBe('username webauthn');

			await goToPassword();

			expect(field('input[autocomplete=username]').value).toBe(
				'luna@exemplo.com',
			);
			expect(field('#password').autocomplete).toBe('current-password');
		});
	});

	describe('password step', () => {
		it('returns to the page the person came from', async () => {
			await create('/library?a=1');
			auth.login.mockReturnValue(ok(TOKENS));
			await goToPassword();
			await fill('#password', 'Certa123!');
			await submit();

			expect(auth.login).toHaveBeenCalledTimes(1);

			expect(auth.login).toHaveBeenCalledWith({
				email: 'luna@exemplo.com',
				password: 'Certa123!',
			});
			expect(navigate).toHaveBeenCalledTimes(1);
			expect(navigate).toHaveBeenCalledWith('/library?a=1');
		});

		it('says the same for an unknown account and a wrong password', async () => {
			await create();
			await goToPassword();
			await fill('#password', 'errada123');

			for (const message of ['User not exists', 'Invalid password']) {
				auth.login.mockReturnValue(failure(401, message));
				await submit();
				expect(alertText()).toBe('E-mail ou senha inválidos');
			}
			expect(
				field('#password').getAttribute('aria-describedby'),
			).toContain('form-error');
			expect(document.activeElement).toBe(field('#password'));
		});

		it('tells rate limiting and a lost connection apart from a wrong password', async () => {
			await create();
			await goToPassword();
			await fill('#password', 'Certa123!');

			auth.login.mockReturnValue(failure(429));
			await submit();
			expect(alertText()).toContain('Muitas tentativas');

			auth.login.mockReturnValue(failure(0));
			await submit();
			expect(alertText()).toContain('Sem conexão');
		});

		it('sends one request however often the form is submitted', async () => {
			await create();
			auth.login.mockReturnValue(NEVER);
			await goToPassword();
			await fill('#password', 'Certa123!');
			await submit();
			await submit();

			expect(auth.login).toHaveBeenCalledTimes(1);
		});

		it('goes back with the e-mail, without the password and without the pending sign-in', async () => {
			await create();
			const response = new Subject<never>();
			auth.login.mockReturnValue(response);
			await goToPassword();
			await fill('#password', 'Certa123!');
			await submit();

			component.goBack();
			response.next(new HttpResponse({ body: TOKENS }) as never);
			await fixture.whenStable();

			expect(field('#email').value).toBe('luna@exemplo.com');
			expect(component.form.getRawValue().password).toBe('');
			expect(component.isLoading()).toBe(false);
			expect(navigate).not.toHaveBeenCalled();
		});
	});

	describe('two-step verification', () => {
		beforeEach(async () => {
			await create();
			await goToMfa();
		});

		async function typeCode(code: string): Promise<void> {
			component.form.controls.mfaCode.setValue(code);
			await submit();
		}

		it('sends the code with the challenge received', async () => {
			auth.verifyMfaLogin.mockReturnValue(ok(TOKENS));
			await typeCode('123456');

			expect(auth.verifyMfaLogin).toHaveBeenCalledTimes(1);

			expect(auth.verifyMfaLogin).toHaveBeenCalledWith(
				'challenge',
				'123456',
			);
			expect(navigate).toHaveBeenCalledTimes(1);
			expect(navigate).toHaveBeenCalledWith('/books');
		});

		it('does not send an incomplete code', async () => {
			await typeCode('123');

			expect(auth.verifyMfaLogin).not.toHaveBeenCalled();
			expect(alertText()).toContain('6 dígitos');
		});

		it('stays on the step when the code is wrong', async () => {
			auth.verifyMfaLogin.mockReturnValue(
				failure(401, 'Invalid MFA code'),
			);
			await typeCode('111111');

			expect(component.step()).toBe('mfa');
			expect(alertText()).toContain('Código inválido');
		});

		it('asks for the password again when the challenge expired', async () => {
			auth.verifyMfaLogin.mockReturnValue(
				failure(401, 'Invalid MFA challenge token'),
			);
			await typeCode('111111');

			expect(component.step()).toBe('password');
			expect(alertText()).toContain('expirou');
		});
	});

	describe('passkey', () => {
		const options = { challenge: 'AAAA', rpId: 'localhost' };

		beforeEach(async () => {
			await create();
			auth.beginPasskeyAuthentication.mockClear();
			auth.beginPasskeyAuthentication.mockReturnValue(of(options));
		});

		it('works without an e-mail and explains when the device has none', async () => {
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			vi.spyOn(navigator.credentials, 'get').mockRejectedValue(
				new DOMException('no', 'NotAllowedError'),
			);

			await component.signInWithPasskey();
			await fixture.whenStable();

			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledTimes(1);

			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledWith(
				undefined,
			);
			expect(alertText()).toContain('Nenhuma chave de acesso');
			expect(component.isLoading()).toBe(false);
		});

		it('sends the e-mail when there is a valid one', async () => {
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			await goToPassword();
			auth.beginPasskeyAuthentication.mockReturnValue(
				failure(401, 'User not found'),
			);

			await component.signInWithPasskey();
			await fixture.whenStable();

			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledTimes(1);

			expect(auth.beginPasskeyAuthentication).toHaveBeenCalledWith(
				'luna@exemplo.com',
			);
			expect(alertText()).toBe(
				'Não foi possível entrar com a chave de acesso.',
			);
		});

		it('fails silently while only offered as autofill', async () => {
			vi.spyOn(console, 'debug').mockReturnValue(undefined);
			auth.beginPasskeyAuthentication.mockReturnValue(failure(429));

			await component.signInWithPasskey(true);
			await fixture.whenStable();

			expect(alertText()).toBeUndefined();
		});
	});
});
