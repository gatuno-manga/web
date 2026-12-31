import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from '@core/services/storage/local-storage.service';
import { DEFAULT_SETTINGS } from '@models/settings.models';
import type { MockedObject } from 'vitest';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
	let service: SettingsService;
	let localStorageService: MockedObject<LocalStorageService>;

	beforeEach(() => {
		const localStorageSpy = {
			get: vi.fn().mockName('LocalStorageService.get'),
			set: vi.fn().mockName('LocalStorageService.set'),
		};
		localStorageSpy.get.mockReturnValue(null);

		TestBed.configureTestingModule({
			providers: [
				SettingsService,
				{ provide: LocalStorageService, useValue: localStorageSpy },
			],
		});

		service = TestBed.inject(SettingsService);
		localStorageService = TestBed.inject(
			LocalStorageService,
		) as MockedObject<LocalStorageService>;
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	it('should initialize with DEFAULT_SETTINGS when no saved settings', () => {
		expect(service.getSettings()).toEqual(DEFAULT_SETTINGS);
	});

	it('should initialize with saved settings from local storage', () => {
		const savedSettings = { ...DEFAULT_SETTINGS, grayScale: true };
		const localStorageSpy = {
			get: vi.fn().mockName('LocalStorageService.get'),
			set: vi.fn().mockName('LocalStorageService.set'),
		};
		localStorageSpy.get.mockReturnValue(savedSettings);

		const newService = new SettingsService(
			localStorageSpy as unknown as LocalStorageService,
		);
		expect(newService.getSettings().grayScale).toBe(true);
		expect(newService.getSettings().asidePosition).toBe(
			DEFAULT_SETTINGS.asidePosition,
		);
	});

	it('should update settings and persist to local storage', () => {
		const newPartial = { showPageNumbers: false };
		service.updateSettings(newPartial);
		expect(service.getSettings().showPageNumbers).toBe(false);
		expect(localStorageService.set).toHaveBeenCalledWith(
			'reader-settings',
			expect.any(Object),
		);
	});

	it('should update line height independently', () => {
		const defaultLetterSpacing = service.getSettings().letterSpacing;

		service.setLineHeight(2.2);

		expect(service.getSettings().lineHeight).toBe(2.2);
		expect(service.getSettings().letterSpacing).toBe(defaultLetterSpacing);
	});

	it('should clamp line height limits', () => {
		service.setLineHeight(10);
		expect(service.getSettings().lineHeight).toBe(3);

		service.setLineHeight(0.1);
		expect(service.getSettings().lineHeight).toBe(1);
	});

	it('should update letter spacing independently', () => {
		const defaultLineHeight = service.getSettings().lineHeight;

		service.setLetterSpacing(1.7);

		expect(service.getSettings().letterSpacing).toBe(1.7);
		expect(service.getSettings().lineHeight).toBe(defaultLineHeight);
	});

	it('should clamp letter spacing limits', () => {
		service.setLetterSpacing(50);
		expect(service.getSettings().letterSpacing).toBe(10);

		service.setLetterSpacing(-5);
		expect(service.getSettings().letterSpacing).toBe(-2);
	});
});
