import { TestBed } from '@angular/core/testing';
import { BackgroundSyncRegistrationService } from './background-sync-registration.service';

describe('BackgroundSyncRegistrationService onSync', () => {
	const ask = (data: unknown) => {
		const { port1, port2 } = new MessageChannel();
		const answered = new Promise((resolve) => {
			port1.onmessage = resolve;
		});
		navigator.serviceWorker.dispatchEvent(
			new MessageEvent('message', { data, ports: [port2] }),
		);
		return answered;
	};
	const request = { type: 'background-sync', tag: 'progress' };
	let stop: () => void;

	afterEach(() => stop());

	it('should answer the worker only after the page has synced', async () => {
		const steps: string[] = [];
		stop = TestBed.inject(BackgroundSyncRegistrationService).onSync(
			'progress',
			async () => {
				await new Promise((resolve) => setTimeout(resolve));
				steps.push('synced');
			},
		);

		await ask(request);
		steps.push('answered');

		expect(steps).toEqual(['synced', 'answered']);
	});

	it('should ignore other messages, and every message after it stops', () => {
		const sync = vi.fn().mockName('sync').mockResolvedValue(undefined);
		stop = TestBed.inject(BackgroundSyncRegistrationService).onSync(
			'progress',
			sync,
		);

		ask({ ...request, tag: 'other' });
		ask({ type: 'PUSH' });
		stop();
		ask(request);

		expect(sync).not.toHaveBeenCalled();
	});
});
