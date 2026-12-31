import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LocalStorageService } from '@core/services/storage/local-storage.service';
import { ThemeService } from '@core/services/theme/theme.service';
import { SettingsService } from '@features/user/services/settings.service';
import { AppearanceComponent } from './appearance.component';

describe('AppearanceComponent', () => {
	let fixture: ComponentFixture<AppearanceComponent>;
	let element: HTMLElement;
	const theme = signal('dark');
	const themeService = {
		currentTheme: theme,
		setTheme: jasmine
			.createSpy('setTheme')
			.and.callFake((value: string) => theme.set(value)),
	};
	let stored: Record<string, unknown>;

	const button = (name: string) =>
		element.querySelector<HTMLButtonElement>(
			`[aria-label="${name}"]`,
		) as HTMLButtonElement;
	const create = async () => {
		fixture = TestBed.createComponent(AppearanceComponent);
		element = fixture.nativeElement;
		await fixture.whenStable();
	};

	beforeEach(() => {
		theme.set('dark');
		stored = {
			'book-list-settings': { listMode: 'pagination', limit: 99 },
		};
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				{ provide: ThemeService, useValue: themeService },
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

	it('applies the theme at once', async () => {
		await create();
		const radio = (value: string) =>
			element.querySelector(`[value=${value}]`) as HTMLInputElement;
		expect(radio('dark').checked).toBeTrue();

		radio('dracula').click();

		expect(themeService.setTheme).toHaveBeenCalledWith('dracula');
	});

	it('offers the choice of animations saved for the whole site', async () => {
		stored['motion'] = 'reduced';
		await create();

		expect(element.querySelector('app-select')?.textContent).toContain(
			'Reduzidas',
		);
	});

	it('saves the number of books and stops at the maximum', async () => {
		await create();
		button('Mais livros por página').click();
		await fixture.whenStable();

		expect(stored['book-list-settings']).toEqual({
			listMode: 'pagination',
			limit: 100,
		});
		expect(button('Mais livros por página').disabled).toBeTrue();
	});

	it('keeps changing while the button is held, and stops on release', async () => {
		await create();
		jasmine.clock().install();
		try {
			const less = button('Menos livros por página');
			less.dispatchEvent(new PointerEvent('pointerdown'));
			jasmine.clock().tick(400 + 80 * 4);
			less.dispatchEvent(new PointerEvent('pointerup'));
			jasmine.clock().tick(1000);
		} finally {
			jasmine.clock().uninstall();
		}

		expect(fixture.componentInstance.bookSettings().limit).toBe(94);
	});

	it('saves a custom decimal separator', async () => {
		await create();
		const component = fixture.componentInstance;
		component.onDecimalSeparatorChange('custom');
		component.onCustomDecimalSeparatorChange('-');

		expect(
			TestBed.inject(SettingsService).getSettings().decimalSeparator,
		).toBe('-');
		expect(component.selectedDecimalOption).toBe('custom');
	});
});
