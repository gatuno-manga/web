import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { AccountSecurityService } from '@features/user/services/account-security.service';
import { ActiveSession } from '@models/account-security.models';
import { of, throwError } from 'rxjs';
import { SecurityComponent } from './security.component';

const SECRET = 'JBSWY3DPEHPK3PXP';
const CODES = ['AAAAA-11111', 'BBBBB-22222'];

const createSession = (id: string, isCurrent: boolean): ActiveSession => ({
	id,
	isCurrent,
	deviceLabel: 'Chrome',
	deviceId: null,
	clientPlatform: null,
	ipAddress: null,
	userAgent: null,
	authMethod: 'password',
	mfaVerified: false,
	riskLevel: 'low',
	lastSeenAt: '',
	createdAt: '',
});

describe('SecurityComponent', () => {
	let fixture: ComponentFixture<SecurityComponent>;
	let element: HTMLElement;
	const service = jasmine.createSpyObj<AccountSecurityService>(
		'AccountSecurityService',
		[
			'getSessions',
			'listPasskeys',
			'getMfaStatus',
			'beginTotpSetup',
			'verifyTotpSetup',
			'disableTotp',
			'revokeSession',
			'revokeOtherSessions',
			'deletePasskey',
		],
	);
	const notifications = jasmine.createSpyObj<NotificationService>(
		'NotificationService',
		['success', 'error'],
	);

	const mfaSwitch = () =>
		element.querySelector('app-switch input') as HTMLInputElement;
	const press = async (label: string) => {
		const button = Array.from(element.querySelectorAll('button')).find(
			(b) => b.textContent?.trim() === label,
		);
		if (!button) throw new Error(`No button "${label}"`);
		button.click();
		await fixture.whenStable();
	};
	const create = async (totpEnabled: boolean) => {
		service.getMfaStatus.and.returnValue(
			of({ totpEnabled, backupCodesRemaining: 0 }),
		);
		fixture = TestBed.createComponent(SecurityComponent);
		element = fixture.nativeElement;
		await fixture.whenStable();
	};
	const openSetup = async () => {
		mfaSwitch().click();
		await fixture.whenStable();
	};
	const confirmSetup = async (code: string) => {
		fixture.componentInstance.mfaSetupCode.set(code);
		await fixture.whenStable();
		await press('Ativar');
	};

	beforeEach(() => {
		service.getSessions.and.returnValue(
			of([createSession('s1', true), createSession('s2', false)]),
		);
		service.listPasskeys.and.returnValue(of([]));
		service.beginTotpSetup.and.returnValue(
			of({
				secret: SECRET,
				otpauthUri: `otpauth://totp/x?secret=${SECRET}`,
			}),
		);
		service.verifyTotpSetup.and.returnValue(
			of({ enabled: true, backupCodes: CODES }),
		);
		service.disableTotp.and.returnValue(of({ enabled: false }));
		service.disableTotp.calls.reset();
		service.revokeSession.and.returnValue(of({ message: '' }));
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				{ provide: AccountSecurityService, useValue: service },
				{ provide: NotificationService, useValue: notifications },
			],
		});
	});

	it('turns on only after the code is accepted, and then shows the codes', async () => {
		await create(false);
		await openSetup();
		expect(mfaSwitch().checked).toBeFalse();
		expect(
			element.querySelector('.qr path')?.getAttribute('d'),
		).toBeTruthy();

		await confirmSetup('123456');
		expect(mfaSwitch().checked).toBeTrue();
		expect(
			Array.from(element.querySelectorAll('.codes li')).map(
				(li) => li.textContent,
			),
		).toEqual(CODES);

		await press('Já guardei');
		expect(element.textContent).not.toContain(CODES[0]);
	});

	it('keeps the QR code open when the code is wrong', async () => {
		service.verifyTotpSetup.and.returnValue(
			throwError(() => new Error('400')),
		);
		await create(false);
		await openSetup();
		await confirmSetup('111111');

		expect(element.querySelector('[role=alert]')?.textContent).toContain(
			'O código não foi aceito',
		);
		expect(element.querySelector('.qr')).not.toBeNull();
		expect(mfaSwitch().checked).toBeFalse();
	});

	it('never sends the secret or the codes to the console, storage or URL', async () => {
		const written: unknown[] = [];
		for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
			spyOn(console, method).and.callFake((...args) => {
				written.push(...args.map((arg) => String(arg?.message ?? arg)));
			});
		spyOn(Storage.prototype, 'setItem').and.callFake((key, value) => {
			written.push(key, value);
		});
		service.verifyTotpSetup.and.returnValue(
			throwError(() => new Error(`refused 111111 ${SECRET}`)),
		);
		await create(false);
		await openSetup();
		await confirmSetup('111111');
		service.verifyTotpSetup.and.returnValue(
			of({ enabled: true, backupCodes: CODES }),
		);
		await confirmSetup('123456');
		expect(element.textContent).toContain(CODES[0]);

		written.push(location.href, document.cookie);
		const everything = written.join(' ');
		for (const value of [SECRET, '111111', '123456', ...CODES])
			expect(everything).not.toContain(value);
	});

	it('forgets the secret when the setup is cancelled', async () => {
		await create(false);
		await openSetup();
		await press('Cancelar');

		expect(fixture.componentInstance.mfaSetup()).toBeNull();
		expect(element.querySelector('.panel')).toBeNull();
	});

	it('turns off only with a code, typed with or without spaces', async () => {
		await create(true);
		mfaSwitch().click();
		await fixture.whenStable();
		expect(mfaSwitch().checked).toBeTrue();
		expect(service.disableTotp).not.toHaveBeenCalled();

		fixture.componentInstance.mfaDisableCode.set('482 915');
		await fixture.whenStable();
		await press('Desligar');

		expect(service.disableTotp).toHaveBeenCalledOnceWith('482915');
		expect(mfaSwitch().checked).toBeFalse();
	});

	it('does not offer the switch while the state is unknown', async () => {
		service.getMfaStatus.and.returnValue(
			throwError(() => new Error('offline')),
		);
		fixture = TestBed.createComponent(SecurityComponent);
		element = fixture.nativeElement;
		await fixture.whenStable();

		expect(mfaSwitch().disabled).toBeTrue();
		expect(element.querySelector('[role=alert]')).not.toBeNull();
	});

	it('ends another session but not the current one', async () => {
		await create(false);
		expect(
			element.querySelectorAll('[aria-label^="Encerrar a sessão"]')
				.length,
		).toBe(1);
		await press('Encerrar');

		expect(service.revokeSession.calls.mostRecent().args[0]).toBe('s2');
	});
});
