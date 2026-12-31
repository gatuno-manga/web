import { TestBed } from '@angular/core/testing';
import { ModalNotificationService } from './modal-notification.service';

describe('ModalNotificationService', () => {
	let service: ModalNotificationService;

	beforeEach(() => {
		TestBed.configureTestingModule({});
		service = TestBed.inject(ModalNotificationService);
	});

	it('should emit modal notification when show is called', () => {
		const emitted = vi.fn();
		service.modal$.subscribe(emitted);

		service.show('Title', 'Desc', [
			{ label: 'OK', type: 'primary' } as any,
			{ label: 'Cancel', type: 'primary' } as any,
		]);
		TestBed.tick();

		const modal = emitted.mock.lastCall?.[0];
		expect(modal?.title).toBe('Title');
		expect(modal?.description).toBe('Desc');
		expect(modal?.type).toBe('info');
		expect(modal?.buttons.length).toBe(2);
	});
});
