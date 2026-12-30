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
		toggleAllNotifications: jasmine.createSpy('toggleAllNotifications'),
		togglePushSubscription: jasmine.createSpy('togglePushSubscription'),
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
		service.togglePushSubscription.calls.reset();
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
		service.togglePushSubscription.and.callFake(async () =>
			service.isPushEnabled.set(true),
		);
		push().click();
		await fixture.whenStable();

		expect(service.togglePushSubscription).toHaveBeenCalledOnceWith(true);
		expect(push().checked).toBeTrue();
		expect(push().disabled).toBeFalse();
	});

	it('goes back and explains when the browser does not accept', async () => {
		let refuse = (_error: Error) => {};
		service.togglePushSubscription.and.returnValue(
			new Promise<void>((_, reject) => {
				refuse = reject;
			}),
		);
		push().click();
		await fixture.whenStable();
		expect(push().checked).toBeTrue();
		expect(push().disabled).toBeTrue();

		refuse(new Error('no'));
		await new Promise((resolve) => setTimeout(resolve));
		await fixture.whenStable();

		expect(push().checked).toBeFalse();
		expect(text()).toContain('Não foi possível mudar os avisos');
	});

	it('explains the block and does not offer the switch', async () => {
		service.isPushDenied.set(true);
		await fixture.whenStable();

		expect(push().disabled).toBeTrue();
		expect(text()).toContain('O navegador bloqueou');
	});

	it('needs an account only for the browser notifications', async () => {
		signedIn.set(false);
		await fixture.whenStable();

		expect(push().disabled).toBeTrue();
		expect(text()).toContain('Entre na sua conta');
		expect(
			fixture.nativeElement.querySelector('app-switch input').disabled,
		).toBeFalse();
	});
});
