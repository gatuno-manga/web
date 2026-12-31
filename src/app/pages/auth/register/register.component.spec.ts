import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { NEVER, of, throwError } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { RegisterComponent } from './register.component';

describe('RegisterComponent', () => {
	let fixture: ComponentFixture<RegisterComponent>;
	let component: RegisterComponent;
	let host: HTMLElement;
	let auth: MockedObject<AuthService>;
	let navigate: Mock;

	async function create(returnUrl?: string): Promise<void> {
		auth = {
			register: vi.fn().mockName('AuthService.register'),
		} as unknown as MockedObject<AuthService>;
		await TestBed.configureTestingModule({
			imports: [RegisterComponent, SharedTestingModule],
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
		fixture = TestBed.createComponent(RegisterComponent);
		component = fixture.componentInstance;
		host = fixture.nativeElement;
		document.body.appendChild(host);
		await fixture.whenStable();
	}

	async function submit(
		password = 'Certa123!',
		confirmPassword = password,
	): Promise<void> {
		component.form.setValue({
			email: 'luna@exemplo.com',
			password,
			confirmPassword,
		});
		host.querySelector('form')?.requestSubmit();
		await fixture.whenStable();
	}

	const rejectWith = (status: number, message: string | string[]) =>
		auth.register.mockReturnValue(
			throwError(
				() => new HttpErrorResponse({ status, error: { message } }),
			),
		);
	const errorOf = (id: string) =>
		host.querySelector(`#${id}-error`)?.textContent?.trim();

	afterEach(() => host.remove());

	it('creates the account and goes home', async () => {
		await create();
		auth.register.mockReturnValue(of(new HttpResponse<never>()));
		await submit();

		expect(auth.register).toHaveBeenCalledTimes(1);

		expect(auth.register).toHaveBeenCalledWith({
			email: 'luna@exemplo.com',
			password: 'Certa123!',
		});
		expect(navigate).toHaveBeenCalledTimes(1);
		expect(navigate).toHaveBeenCalledWith('/home');
	});

	it('returns to the page the person came from', async () => {
		await create('/library');
		auth.register.mockReturnValue(of(new HttpResponse<never>()));
		await submit();

		expect(navigate).toHaveBeenCalledTimes(1);

		expect(navigate).toHaveBeenCalledWith('/library');
	});

	for (const [rule, password] of [
		['8 characters', 'Abc12!'],
		['an uppercase letter', 'certa123!'],
		['a lowercase letter', 'CERTA123!'],
		['a number', 'CertaCerta!'],
		['a symbol', 'Certa1234'],
	]) {
		it(`does not send a password without ${rule}`, async () => {
			await create();
			await submit(password);

			expect(auth.register).not.toHaveBeenCalled();
			expect(document.activeElement?.id).toBe('password');
		});
	}

	it('points at the confirmation when the passwords differ', async () => {
		await create();
		await submit('Certa123!', 'Certa123?');

		expect(auth.register).not.toHaveBeenCalled();
		expect(errorOf('confirmPassword')).toBe('As senhas não são iguais');
		expect(document.activeElement?.id).toBe('confirmPassword');
	});

	it('accepts the confirmation once the password is corrected to match it', async () => {
		await create();
		await submit('Certa123?', 'Certa123!');
		component.form.controls.password.setValue('Certa123!');

		expect(component.form.valid).toBe(true);
	});

	it('shows an e-mail already in use on its field', async () => {
		await create();
		rejectWith(400, 'User already exists');
		await submit();

		expect(errorOf('email')).toBe('Este e-mail já está em uso.');
		expect(document.activeElement?.id).toBe('email');
	});

	it('shows what the API refused on the field it refused', async () => {
		await create();
		rejectWith(400, ['email must be an email']);
		await submit();

		expect(errorOf('email')).toContain('e-mail válido');
		expect(errorOf('password')).toBeFalsy();
	});

	it('announces a failure that belongs to no field', async () => {
		await create();
		rejectWith(429, 'ThrottlerException: Too Many Requests');
		await submit();

		expect(host.querySelector('[role=alert]')?.textContent).toContain(
			'Muitas tentativas',
		);
	});

	it('sends one request however often the form is submitted', async () => {
		await create();
		auth.register.mockReturnValue(NEVER);
		await submit();
		await submit();

		expect(auth.register).toHaveBeenCalledTimes(1);
	});
});
