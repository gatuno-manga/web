import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	ScrollRestorationService,
	ScrollRestorationState,
} from './scroll-restoration.service';

describe('ScrollRestorationService', () => {
	let service: ScrollRestorationService;
	const storagePrefix = '@gatuno/scroll';

	beforeEach(() => {
		sessionStorage.clear();

		TestBed.configureTestingModule({
			providers: [
				ScrollRestorationService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
			],
		});
		service = TestBed.inject(ScrollRestorationService);
	});

	afterEach(() => {
		sessionStorage.clear();
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	describe('save()', () => {
		it('should store scrollY in sessionStorage', () => {
			vi.spyOn(window, 'scrollY', 'get').mockReturnValue(500);

			service.save('test-key');

			const raw = sessionStorage.getItem(`${storagePrefix}/test-key`);
			expect(raw).not.toBeNull();
			const parsed = JSON.parse(raw as string);
			expect(parsed.scrollY).toBe(500);
		});

		it('should include extra data when provided', () => {
			vi.spyOn(window, 'scrollY', 'get').mockReturnValue(200);

			service.save('test-key', { infiniteScrollPage: 3 });

			const raw = sessionStorage.getItem(`${storagePrefix}/test-key`);
			const parsed = JSON.parse(raw as string);
			expect(parsed.infiniteScrollPage).toBe(3);
		});
	});

	describe('get()', () => {
		it('should return null when no data is saved', () => {
			expect(service.get('missing-key')).toBeNull();
		});

		it('should deserialize saved state', () => {
			const state: ScrollRestorationState = {
				scrollY: 800,
				infiniteScrollPage: 2,
			};
			sessionStorage.setItem(
				`${storagePrefix}/test-key`,
				JSON.stringify(state),
			);

			const result = service.get('test-key');

			expect(result).toEqual(state);
		});
	});

	describe('consume()', () => {
		it('should return state and remove entry from sessionStorage', () => {
			const state: ScrollRestorationState = { scrollY: 300 };
			sessionStorage.setItem(
				`${storagePrefix}/test-key`,
				JSON.stringify(state),
			);

			const result = service.consume('test-key');

			expect(result).toEqual(state);
			expect(
				sessionStorage.getItem(`${storagePrefix}/test-key`),
			).toBeNull();
		});

		it('should return null when key does not exist', () => {
			expect(service.consume('missing-key')).toBeNull();
		});
	});

	describe('clear()', () => {
		it('should remove entry from sessionStorage', () => {
			const state: ScrollRestorationState = { scrollY: 100 };
			sessionStorage.setItem(
				`${storagePrefix}/test-key`,
				JSON.stringify(state),
			);

			service.clear('test-key');

			expect(
				sessionStorage.getItem(`${storagePrefix}/test-key`),
			).toBeNull();
		});
	});

	describe('restoreAfterRender()', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it('should not call scrollTo when scrollY is 0', () => {
			const scrollSpy = vi
				.spyOn(window, 'scrollTo')
				.mockReturnValue(undefined);
			service.restoreAfterRender(0);
			vi.advanceTimersByTime(500);
			expect(scrollSpy).not.toHaveBeenCalled();
		});

		it('should call window.scrollTo after the initial delay', () => {
			const scrollSpy = vi
				.spyOn(window, 'scrollTo')
				.mockReturnValue(undefined);
			vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1000);

			service.restoreAfterRender(1000);

			// Past the 250ms initial delay and the frame that follows it.
			vi.advanceTimersByTime(300);
			expect(scrollSpy).toHaveBeenCalled();
		});
	});
});
