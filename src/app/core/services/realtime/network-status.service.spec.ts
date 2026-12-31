import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkStatusService } from './network-status.service';

describe('NetworkStatusService', () => {
	let service: NetworkStatusService;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				NetworkStatusService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
			],
		});

		service = TestBed.inject(NetworkStatusService);
	});

	afterEach(() => {
		service.ngOnDestroy();
	});

	it('should be created and report initial online status', () => {
		expect(service).toBeTruthy();
		expect(service.isOnline()).toBe(navigator.onLine);
		expect(service.isOffline()).toBe(!navigator.onLine);
	});

	it('should emit wentOffline$ when offline event is dispatched', () => {
		const seen: boolean[] = [];
		service.wentOffline$.subscribe(() => seen.push(service.isOffline()));

		window.dispatchEvent(new Event('offline'));

		expect(seen).toEqual([true]);
		expect(service.isOnline()).toBe(false);
	});

	it('should emit wentOnline$ when online event is dispatched after being offline', () => {
		// Simula estado offline inicial
		window.dispatchEvent(new Event('offline'));
		expect(service.isOnline()).toBe(false);

		const seen: boolean[] = [];
		service.wentOnline$.subscribe(() => seen.push(service.isOnline()));

		// Transição para online
		window.dispatchEvent(new Event('online'));

		expect(seen).toEqual([true]);
		expect(service.isOffline()).toBe(false);
	});

	it('should not emit wentOnline$ if already online', () => {
		let emitted = false;
		service.wentOnline$.subscribe(() => {
			emitted = true;
		});

		// Já está online (wasOffline = false)
		window.dispatchEvent(new Event('online'));
		expect(emitted).toBe(false);
	});
});
