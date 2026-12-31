import { provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { BehaviorSubject } from 'rxjs';
import { NotificationSettingsService } from './notification-settings.service';

describe('NotificationSettingsService', () => {
	const subscription = new BehaviorSubject<unknown>(null);
	const swPush = {
		isEnabled: true,
		subscription,
		requestSubscription: vi.fn().mockName('requestSubscription'),
		unsubscribe: vi
			.fn()
			.mockName('unsubscribe')
			.mockResolvedValue(undefined),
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
		vi.spyOn(Notification, 'permission', 'get').mockReturnValue(value);

	it('knows when the browser blocked the notifications', () => {
		setPermission('denied');

		expect(create().service.isPushDenied()).toBe(true);
	});

	it('does not take a question not answered yet for a block', () => {
		setPermission('default');

		expect(create().service.isPushDenied()).toBe(false);
	});

	it('holds site updates until the API knows the subscription the browser created', async () => {
		let allow!: (subscription: unknown) => void;
		swPush.requestSubscription.mockReturnValue(
			new Promise((resolve) => {
				allow = resolve;
			}),
		);
		const { service, http } = create();
		const ongoingWork = TestBed.inject(OngoingWorkService);
		const nextStep = () => new Promise((resolve) => setTimeout(resolve));

		const done = service.togglePushSubscription(true);
		http.expectOne('/notifications/push/vapid-key').flush({
			publicKey: 'key',
		});
		await nextStep();
		expect(swPush.requestSubscription).toHaveBeenCalled();
		expect(ongoingWork.isWorking()).toBe(true);

		allow({ endpoint: 'https://push.test/1' });
		await nextStep();
		http.expectOne('/notifications/push/subscribe').flush({});
		await done;
		expect(ongoingWork.isWorking()).toBe(false);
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
		expect(service.isPushEnabled()).toBe(false);
	});
});
