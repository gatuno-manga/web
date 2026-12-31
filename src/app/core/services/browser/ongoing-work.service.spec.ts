import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { OngoingWorkService } from './ongoing-work.service';

describe('OngoingWorkService', () => {
	let service: OngoingWorkService;

	beforeEach(() => {
		service = TestBed.inject(OngoingWorkService);
	});

	it('should keep working until the last of the overlapping works ends', async () => {
		const first = new Subject<void>();
		const second = new Subject<void>();
		const firstTracked = service.track(() => firstValueFrom(first));
		const secondTracked = service.track(() => firstValueFrom(second));

		first.next();
		await firstTracked;
		expect(service.isWorking()).toBeTrue();

		second.next();
		await secondTracked;
		expect(service.isWorking()).toBeFalse();
	});

	it('should not hold updates forever after a work fails', async () => {
		const failure = new Error('sem rede');

		await expectAsync(
			service.track(() => Promise.reject(failure)),
		).toBeRejectedWith(failure);

		expect(service.isWorking()).toBeFalse();
	});
});
