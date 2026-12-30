import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { BehaviorSubject } from 'rxjs';
import { NotificationSettingsService } from './notification-settings.service';

describe('NotificationSettingsService', () => {
	const subscription = new BehaviorSubject<unknown>(null);
	const swPush = {
		isEnabled: true,
		subscription,
		requestSubscription: jasmine.createSpy('requestSubscription'),
		unsubscribe: jasmine.createSpy('unsubscribe').and.resolveTo(),
	};

	const create = () => {
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				{ provide: SwPush, useValue: swPush },
			],
		});
		return {
			service: TestBed.inject(NotificationSettingsService),
			http: TestBed.inject(HttpTestingController),
		};
	};
	const setPermission = (value: NotificationPermission) =>
		spyOnProperty(Notification, 'permission').and.returnValue(value);

	it('knows when the browser blocked the notifications', () => {
		setPermission('denied');

		expect(create().service.isPushDenied()).toBeTrue();
	});

	it('does not take a question not answered yet for a block', () => {
		setPermission('default');

		expect(create().service.isPushDenied()).toBeFalse();
	});

	it('tells the API which subscription to delete', async () => {
		subscription.next({ endpoint: 'https://push.test/1' });
		const { service, http } = create();
		const done = service.togglePushSubscription(false);
		await Promise.resolve();
		await Promise.resolve();

		const request = http.expectOne(
			(req) => req.url === '/notifications/push/unsubscribe',
		);
		expect(request.request.params.get('endpoint')).toBe(
			'https://push.test/1',
		);
		request.flush({ success: true });
		await done;

		expect(swPush.unsubscribe).toHaveBeenCalled();
		expect(service.isPushEnabled()).toBeFalse();
	});
});
