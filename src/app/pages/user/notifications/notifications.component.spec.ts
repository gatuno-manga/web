import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NotificationSettingsService } from '@features/user/services/notification-settings.service';
import { NotificationsSettingsComponent } from './notifications.component';

describe('NotificationsSettingsComponent', () => {
	let fixture: ComponentFixture<NotificationsSettingsComponent>;
	const signedIn = signal(true);
	const service = {
		isPushSupported: signal(true),
		isPushDenied: signal(false),
		isPushEnabled: signal(false),
		enableAllNotifications: signal(true),
		toggleAllNotifications: vi.fn().mockName('toggleAllNotifications'),
		togglePushSubscription: vi.fn().mockName('togglePushSubscription'),
	};

	const text = () => fixture.nativeElement.textContent as string;
	const push = () =>
		fixture.nativeElement.querySelectorAll(
			'app-switch input',
		)[1] as HTMLInputElement;

	beforeEach(async () => {
		signedIn.set(true);
		service.isPushSupported.set(true);
		service.isPushDenied.set(false);
		service.isPushEnabled.set(false);
		service.togglePushSubscription.mockClear();
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				{ provide: NotificationSettingsService, useValue: service },
				{
					provide: UserTokenService,
					useValue: { hasValidAccessTokenSignal: signedIn },
				},
			],
		});
		fixture = TestBed.createComponent(NotificationsSettingsComponent);
		await fixture.whenStable();
	});

	it('asks the browser when the switch is turned on', async () => {
		service.togglePushSubscription.mockImplementation(async () =>
			service.isPushEnabled.set(true),
		);
		push().click();
		await fixture.whenStable();

		expect(service.togglePushSubscription).toHaveBeenCalledTimes(1);

		expect(service.togglePushSubscription).toHaveBeenCalledWith(true);
		expect(push().checked).toBe(true);
		expect(push().disabled).toBe(false);
	});

	it('goes back and explains when the browser does not accept', async () => {
		let refuse = (_error: Error) => {};
		service.togglePushSubscription.mockReturnValue(
			new Promise<void>((_, reject) => {
				refuse = reject;
			}),
		);
		push().click();
		await fixture.whenStable();
		expect(push().checked).toBe(true);
		expect(push().disabled).toBe(true);

		refuse(new Error('no'));
		await new Promise((resolve) => setTimeout(resolve));
		await fixture.whenStable();

		expect(push().checked).toBe(false);
		expect(text()).toContain('Não foi possível mudar os avisos');
	});

	it('explains the block and does not offer the switch', async () => {
		service.isPushDenied.set(true);
		await fixture.whenStable();

		expect(push().disabled).toBe(true);
		expect(text()).toContain('O navegador bloqueou');
	});

	it('needs an account only for the browser notifications', async () => {
		signedIn.set(false);
		await fixture.whenStable();

		expect(push().disabled).toBe(true);
		expect(text()).toContain('Entre na sua conta');
		expect(
			fixture.nativeElement.querySelector('app-switch input').disabled,
		).toBe(false);
	});
});
