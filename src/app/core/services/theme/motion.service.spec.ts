import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from '@core/services/storage/local-storage.service';
import { MotionService } from './motion.service';

describe('MotionService', () => {
	const root = document.documentElement;
	let stored: Record<string, unknown>;
	let device: {
		matches: boolean;
		change?: () => void;
	};

	const create = () => {
		const service = TestBed.inject(MotionService);
		TestBed.tick();
		return service;
	};

	beforeEach(() => {
		stored = {};
		device = { matches: false };
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			get matches() {
				return device.matches;
			},
			addEventListener: (_: string, listener: () => void) => {
				device.change = listener;
			},
			removeEventListener: () => undefined,
		} as unknown as MediaQueryList);
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				{
					provide: LocalStorageService,
					useValue: {
						get: (key: string) => stored[key] ?? null,
						set: (key: string, value: unknown) => {
							stored[key] = value;
						},
					},
				},
			],
		});
	});

	afterEach(() => root.removeAttribute('data-motion'));

	it('follows the device until something is chosen, even when it changes', () => {
		const service = create();
		expect(service.reduced()).toBe(false);
		expect(root.hasAttribute('data-motion')).toBe(false);

		device.matches = true;
		device.change?.();

		expect(service.reduced()).toBe(true);
	});

	it('lets the choice win over the device, and keeps it', () => {
		device.matches = true;
		const service = create();

		service.setPreference('full');
		TestBed.tick();

		expect(service.reduced()).toBe(false);
		expect(root.getAttribute('data-motion')).toBe('full');
		expect(stored['motion']).toBe('full');
	});

	it('keeps the choice of who had reduced the animations of the reader', () => {
		stored['reader-settings'] = { reduceMotion: true };

		expect(create().preference()).toBe('reduced');
		expect(root.getAttribute('data-motion')).toBe('reduced');
	});

	it('does not bring the old reader option back after another choice', () => {
		stored['reader-settings'] = { reduceMotion: true };
		stored['motion'] = 'auto';

		expect(create().preference()).toBe('auto');
	});

	it('turns animations on when the switch goes off on a device that reduces them', () => {
		device.matches = true;
		const service = create();

		service.setReduced(false);

		expect(service.reduced()).toBe(false);
	});
});
