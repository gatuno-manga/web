import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	Injector,
	inject,
	OnInit,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import {
	NonNullableFormBuilder,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { authErrorMessage } from '@features/authentication/utils/auth-error-message.util';
import {
	isAuthTokensResponse,
	isMfaChallengeResponse,
	loginResponse,
} from '@models/user.models';
import { emailValidator } from '@shared/validators/email.validator';
import {
	PublicKeyCredentialRequestOptionsJSON,
	startAuthentication,
	WebAuthnAbortService,
} from '@simplewebauthn/browser';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { MfaInputComponent } from '@ui/atoms/inputs/mfa-input/mfa-input.component';
import {
	PasswordInputComponent,
	TextInputComponent,
} from '@ui/atoms/inputs/text-input/text-input.component';
import { firstValueFrom, Subscription } from 'rxjs';

type LoginStep = 'email' | 'password' | 'mfa';

const INVALID_RESPONSE = 'Resposta de autenticação inválida. Tente de novo.';

const HEADERS: Record<LoginStep, { title: string; subtitle: string }> = {
	email: {
		title: 'Entre na sua conta',
		subtitle: 'Use seu e-mail ou uma chave de acesso',
	},
	password: {
		title: 'Entre na sua conta',
		subtitle: 'Digite sua senha para continuar',
	},
	mfa: {
		title: 'Verificação em 2 etapas',
		subtitle: 'Insira o código de 6 dígitos do seu app autenticador',
	},
};

@Component({
	selector: 'app-login',
	imports: [
		TextInputComponent,
		ButtonComponent,
		ReactiveFormsModule,
		RouterModule,
		PasswordInputComponent,
		MfaInputComponent,
		NgTemplateOutlet,
		IconsComponent,
	],
	templateUrl: './login.component.html',
	styleUrl: './login.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent implements OnInit {
	private readonly authService = inject(AuthService);
	private readonly router = inject(Router);
	private readonly metaService = inject(MetaDataService);
	private readonly injector = inject(Injector);
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly returnUrl =
		inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl') ||
		'/books';

	readonly form = inject(NonNullableFormBuilder).group({
		email: ['', [Validators.required, emailValidator]],
		password: ['', [Validators.required]],
		mfaCode: ['', [Validators.required, Validators.minLength(6)]],
	});

	readonly step = signal<LoginStep>('email');
	readonly isLoading = signal(false);
	readonly error = signal<string | null>(null);
	readonly passkeyError = signal<string | null>(null);
	readonly canGoBack = computed(() => this.step() !== 'email');
	protected readonly submitted = signal(false);
	protected readonly header = computed(() => HEADERS[this.step()]);

	private mfaToken: string | null = null;
	private request?: Subscription;
	/** Only the last passkey attempt counts: a new one, or leaving, drops the others. */
	private passkeyAttempt = 0;

	constructor() {
		this.metaService.setMetaData({
			title: 'Login',
			description: 'Acesse sua conta.',
		});
		// What was typed before the app took over the page must stay as it is.
		afterNextRender(() => {
			const { nativeElement } = this.host;
			if (!nativeElement.contains(document.activeElement)) {
				nativeElement.querySelector('input')?.focus();
			}
		});
		inject(DestroyRef).onDestroy(() => {
			this.cancelPending();
			WebAuthnAbortService.cancelCeremony();
		});
	}

	ngOnInit(): void {
		if (this.isBrowser) {
			// Tenta iniciar a autenticação por passkey (nameless/conditional UI) assim que a página carrega
			void this.signInWithPasskey(true);
		}
	}

	submit(): void {
		if (this.isLoading()) return;

		this.submitted.set(true);
		switch (this.step()) {
			case 'email':
				this.submitEmail();
				break;
			case 'password':
				this.submitPassword();
				break;
			case 'mfa':
				this.submitMfaCode();
				break;
		}
	}

	goBack(): void {
		this.cancelPending();
		this.mfaToken = null;
		// After a passkey without e-mail there is no password step to return to.
		this.goTo(
			this.step() === 'mfa' && this.form.controls.email.valid
				? 'password'
				: 'email',
		);
	}

	private submitEmail(): void {
		if (this.form.controls.email.invalid) {
			this.focusFirstField();
			return;
		}
		this.goTo('password');
	}

	private submitPassword(): void {
		const { email, password } = this.form.getRawValue();
		if (!password) {
			this.focusFirstField();
			return;
		}

		this.send(
			this.authService.login({ email, password }),
			'E-mail ou senha inválidos',
		);
	}

	private submitMfaCode(): void {
		if (!this.mfaToken || this.form.controls.mfaCode.invalid) {
			this.error.set('Digite os 6 dígitos do código.');
			this.focusFirstField();
			return;
		}

		this.send(
			this.authService.verifyMfaLogin(
				this.mfaToken,
				this.form.getRawValue().mfaCode,
			),
			'Código inválido. Confira no app.',
		);
	}

	private send(
		request: ReturnType<AuthService['login']>,
		fallbackMessage: string,
	): void {
		this.startLoading();
		this.request = request.subscribe({
			next: ({ body }) => {
				this.isLoading.set(false);
				this.handleAuthResult(body);
			},
			error: (error: unknown) => {
				this.isLoading.set(false);
				if (isExpiredChallenge(error)) {
					this.goBack();
					this.error.set('A verificação expirou. Entre de novo.');
					return;
				}
				this.error.set(authErrorMessage(error, fallbackMessage));
				this.focusFirstField();
			},
		});
	}

	private handleAuthResult(response: loginResponse | null): void {
		if (response && isMfaChallengeResponse(response)) {
			this.mfaToken = response.mfaToken;
			this.goTo('mfa');
			return;
		}

		if (response && isAuthTokensResponse(response)) {
			void this.router.navigateByUrl(this.returnUrl);
			return;
		}

		this.error.set(INVALID_RESPONSE);
	}

	private goTo(step: LoginStep): void {
		this.form.controls.password.reset();
		this.form.controls.mfaCode.reset();
		this.error.set(null);
		this.passkeyError.set(null);
		this.submitted.set(false);
		this.step.set(step);
		this.focusFirstField();
	}

	private startLoading(): void {
		this.error.set(null);
		this.passkeyError.set(null);
		this.isLoading.set(true);
	}

	private cancelPending(): void {
		this.request?.unsubscribe();
		this.passkeyAttempt++;
		this.isLoading.set(false);
	}

	private focusFirstField(): void {
		afterNextRender(
			() => {
				const field =
					this.host.nativeElement.querySelector<HTMLInputElement>(
						'input:not([readonly])',
					);
				field?.focus();
				field?.select();
			},
			{ injector: this.injector },
		);
	}

	async signInWithPasskey(isAutofill = false): Promise<void> {
		if (this.isLoading()) return;

		const attempt = ++this.passkeyAttempt;
		const isCurrent = () => attempt === this.passkeyAttempt;
		const { email: typed } = this.form.getRawValue();
		const email =
			!isAutofill && this.form.controls.email.valid ? typed : undefined;

		// No modo autofill, não queremos mostrar loading spinner
		let isSilent = isAutofill;
		if (!isSilent) this.startLoading();

		try {
			const options = await firstValueFrom(
				this.authService.beginPasskeyAuthentication(email),
			);
			if (!isCurrent()) return;
			if (!options) {
				throw new Error('Passkey options not received');
			}

			const assertion = await startAuthentication({
				optionsJSON:
					options as object as PublicKeyCredentialRequestOptionsJSON,
				useBrowserAutofill: isAutofill,
			});
			if (!isCurrent()) return;

			// Se chegamos aqui, o usuário selecionou uma passkey
			isSilent = false;
			this.startLoading();

			const { body } = await firstValueFrom(
				this.authService.verifyPasskeyAuthentication(assertion, email),
			);
			if (!isCurrent()) return;

			this.isLoading.set(false);
			this.handleAuthResult(body);
		} catch (error) {
			if (!isCurrent()) return;
			if (isSilent) {
				// Erros silenciosos no autofill (ex: cancelado pelo navegador ou sem suporte)
				console.debug(
					'Conditional UI passkey login skipped or failed',
					error,
				);
				return;
			}

			console.error('Passkey sign-in failed', error);
			this.isLoading.set(false);
			const isNotAllowed =
				(error as { name?: string }).name === 'NotAllowedError';
			this.passkeyError.set(
				!email && isNotAllowed
					? 'Nenhuma chave de acesso neste aparelho. Digite seu e-mail se tiver uma em outro.'
					: authErrorMessage(
							error,
							'Não foi possível entrar com a chave de acesso.',
						),
			);
		}
	}
}

function isExpiredChallenge(error: unknown): boolean {
	return (
		error instanceof HttpErrorResponse &&
		String(error.error?.message).startsWith('Invalid MFA challenge token')
	);
}
