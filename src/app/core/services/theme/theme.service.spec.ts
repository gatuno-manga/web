import { RendererFactory2 } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
	let service: ThemeService;
	const mockRendererFactory = {
		createRenderer: () => ({
			setAttribute: vi.fn().mockName('setAttribute'),
		}),
	} as any;
	const mockCookie = { set: vi.fn().mockName('set') } as any;
	const mockLocal = {
		set: vi.fn().mockName('set'),
		get: vi.fn().mockName('get'),
	} as any;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				{ provide: RendererFactory2, useValue: mockRendererFactory },
			],
		});

		// construct service with PLATFORM_ID mocked to server so effects don't run
		service = new ThemeService(
			'server' as any,
			mockRendererFactory as any,
			mockCookie as any,
			mockLocal as any,
		);
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	it('setTheme should keep the first visit dialog open, so that themes can be compared', () => {
		service.hasUserSelectedTheme.set(false);
		service.setTheme('true-dark');
		expect(service.currentTheme()).toBe('true-dark');
		expect(service.hasUserSelectedTheme()).toBe(false);
	});

	it('setThemeFromServer should set theme in non-browser', () => {
		service.setThemeFromServer('true-dark');
		expect(service.currentTheme()).toBe('true-dark');
	});

	it('should initialize hasUserSelectedTheme as false in browser if no theme is saved', () => {
		mockLocal.get.mockReturnValue(null);
		TestBed.runInInjectionContext(() => {
			const browserService = new ThemeService(
				'browser' as any,
				mockRendererFactory as any,
				mockCookie as any,
				mockLocal as any,
			);
			expect(browserService.hasUserSelectedTheme()).toBe(false);
		});
	});
});
