import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	ElementRef,
	Injector,
	inject,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
	AbstractControl,
	NonNullableFormBuilder,
	ReactiveFormsModule,
	ValidationErrors,
	Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { authErrorMessage } from '@features/authentication/utils/auth-error-message.util';
import { emailValidator } from '@shared/validators/email.validator';
import { minLowercaseValidator } from '@shared/validators/min-lowercase.validator';
import { minNumberValidator } from '@shared/validators/min-number.validator';
import { minSymbolValidator } from '@shared/validators/min-symbol.validator';
import { minUppercaseValidator } from '@shared/validators/min-uppercase.validator';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import {
	PasswordInputComponent,
	TextInputComponent,
} from '@ui/atoms/inputs/text-input/text-input.component';

@Component({
	selector: 'app-register',
	imports: [
		TextInputComponent,
		PasswordInputComponent,
		ButtonComponent,
		ReactiveFormsModule,
		RouterModule,
		IconsComponent,
	],
	templateUrl: './register.component.html',
	styleUrl: './register.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterComponent {
	private readonly authService = inject(AuthService);
	private readonly router = inject(Router);
	private readonly injector = inject(Injector);
	private readonly destroyRef = inject(DestroyRef);
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
	private readonly returnUrl =
		inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl') ||
		'/home';

	readonly form = inject(NonNullableFormBuilder).group({
		email: ['', [Validators.required, emailValidator]],
		password: [
			'',
			[
				Validators.required,
				Validators.minLength(8),
				minUppercaseValidator(1),
				minLowercaseValidator(1),
				minNumberValidator(1),
				minSymbolValidator(1),
			],
		],
		confirmPassword: ['', [Validators.required, matchesPassword]],
	});

	readonly isLoading = signal(false);
	readonly error = signal<string | null>(null);
	protected readonly submitted = signal(false);

	constructor() {
		const { password, confirmPassword } = this.form.controls;
		password.valueChanges
			.pipe(takeUntilDestroyed())
			.subscribe(() => confirmPassword.updateValueAndValidity());

		inject(MetaDataService).setMetaData({
			title: 'Registrar-se',
			description: 'Crie sua conta para acessar conteúdos.',
		});
		this.focus('input');
	}

	submit(): void {
		if (this.isLoading()) return;

		this.submitted.set(true);
		this.error.set(null);
		if (this.form.invalid) {
			this.focus('[aria-invalid]');
			return;
		}

		this.isLoading.set(true);
		const { email, password } = this.form.getRawValue();
		this.authService
			.register({ email, password })
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe({
				next: () => {
					this.isLoading.set(false);
					void this.router.navigateByUrl(this.returnUrl);
				},
				error: (error) => {
					this.isLoading.set(false);
					this.showApiError(error);
				},
			});
	}

	private showApiError(error: { error?: { message?: unknown } }): void {
		const { email, password } = this.form.controls;
		const messages = [error.error?.message].flat().map(String);

		if (messages.includes('User already exists')) {
			email.setErrors({ customError: 'Este e-mail já está em uso.' });
		}
		if (messages.some((message) => message.startsWith('email '))) {
			email.setErrors({ email: true });
		}
		if (messages.some((message) => message.startsWith('password '))) {
			password.setErrors({
				customError: 'A senha não atende às regras abaixo',
			});
		}

		if (this.form.invalid) {
			this.focus('[aria-invalid]');
			return;
		}
		this.error.set(
			authErrorMessage(error, 'Falha ao registrar. Tente novamente.'),
		);
	}

	private focus(selector: string): void {
		afterNextRender(
			() =>
				this.host.nativeElement
					.querySelector<HTMLInputElement>(selector)
					?.focus(),
			{ injector: this.injector },
		);
	}
}

function matchesPassword(control: AbstractControl): ValidationErrors | null {
	const password = control.parent?.get('password')?.value;
	return !control.value || control.value === password
		? null
		: { customError: 'As senhas não são iguais' };
}
