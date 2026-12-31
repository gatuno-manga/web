import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FullscreenService } from '@core/services/browser/fullscreen.service';
import { SettingsService } from '@features/user/services/settings.service';
import { DEFAULT_SETTINGS, ReaderSettings } from '@models/settings.models';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { ReaderSettingsFormComponent } from './reader-settings-form.component';

describe('ReaderSettingsFormComponent', () => {
	let fixture: ComponentFixture<ReaderSettingsFormComponent>;
	let settingsService: SettingsService;

	const host = (): HTMLElement => fixture.nativeElement;
	const headings = () =>
		Array.from(host().querySelectorAll('[role="heading"]'), (h) =>
			h.textContent?.trim(),
		);
	const button = (label: string) =>
		host().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
	const flipSwitch = (label: string) => {
		const row = Array.from(host().querySelectorAll('app-switch')).find(
			(element) => element.textContent?.includes(label),
		);
		row?.querySelector('input')?.click();
		fixture.detectChanges();
	};

	const render = (
		inputs: Record<string, unknown> = {},
		saved: Partial<ReaderSettings> = {},
	) => {
		settingsService.updateSettings(saved);
		fixture = TestBed.createComponent(ReaderSettingsFormComponent);
		for (const [name, value] of Object.entries(inputs)) {
			fixture.componentRef.setInput(name, value);
		}
		fixture.detectChanges();
	};

	beforeEach(() => {
		localStorage.removeItem('@gatuno/reader-settings');
		TestBed.configureTestingModule({
			imports: [ReaderSettingsFormComponent],
			providers: [provideHttpClient()],
		});
		settingsService = TestBed.inject(SettingsService);
	});

	afterEach(() => localStorage.removeItem('@gatuno/reader-settings'));

	it('should only offer the settings that act on the open chapter', () => {
		render({ contentType: 'image', layout: 'panel' });
		expect(headings()).toEqual(['Imagem', 'Leitor', 'Privacidade e tela']);

		render({ contentType: 'text', layout: 'panel' });
		expect(headings()).toEqual([
			'Tema de leitura',
			'Texto',
			'Apoio à leitura',
			'Leitor',
			'Privacidade e tela',
		]);
	});

	it('should save each switch and show the saved state', () => {
		render({ contentType: 'all' });

		flipSwitch('Escala de cinza');
		flipSwitch('Números de página');
		flipSwitch('Manter a tela ligada');
		flipSwitch('Régua de leitura');

		expect(settingsService.getSettings()).toEqual(
			jasmine.objectContaining({
				grayScale: true,
				showPageNumbers: true,
				keepAwake: true,
				readingRuler: true,
			}),
		);
		const on = fixture.debugElement
			.queryAll(
				(node) => node.componentInstance instanceof SwitchComponent,
			)
			.filter((node) => node.componentInstance.value()).length;
		expect(on).toBeGreaterThanOrEqual(4);
	});

	it('should change the reading theme and mark the chosen one', () => {
		render({ contentType: 'text' });
		host().querySelector<HTMLInputElement>('input[value="sepia"]')?.click();
		fixture.detectChanges();

		expect(settingsService.getSettings().readingTheme).toBe('sepia');
		expect(
			host().querySelector<HTMLInputElement>(
				'input[name="reading-theme"]:checked',
			)?.value,
		).toBe('sepia');
	});

	it('should step the text values and stop at the limits', () => {
		render({ contentType: 'text' }, { fontSize: 39, lineHeight: 1.8 });

		button('Aumentar altura da linha')?.click();
		expect(settingsService.getSettings().lineHeight).toBe(1.9);

		button('Aumentar tamanho')?.click();
		fixture.detectChanges();
		expect(settingsService.getSettings().fontSize).toBe(40);
		expect(button('Aumentar tamanho')?.disabled).toBeTrue();
	});

	it('should give the own typography back when the dyslexia mode is turned off', () => {
		const own: Partial<ReaderSettings> = {
			fontFamily: 'Georgia, serif',
			fontSize: 23,
			textAlign: 'justify',
			readingTheme: 'sepia',
			readingRuler: false,
		};
		render({ contentType: 'text' }, own);

		flipSwitch('Modo dislexia');
		expect(settingsService.getSettings()).toEqual(
			jasmine.objectContaining({
				dyslexiaMode: true,
				fontFamily: jasmine.stringContaining('Lexend'),
				readingTheme: 'cream',
				textAlign: 'left',
			}),
		);

		flipSwitch('Modo dislexia');
		expect(settingsService.getSettings()).toEqual(
			jasmine.objectContaining({ ...own, dyslexiaMode: false }),
		);
	});

	it('should only show the idle time while the idle blur is on, as it does nothing otherwise', () => {
		render({}, { privacyBlurOnIdle: false });
		expect(button('Aumentar tempo parado')).toBeNull();

		flipSwitch('Borrar por inatividade');
		button('Aumentar tempo parado')?.click();
		expect(settingsService.getSettings().idleTimeoutSeconds).toBe(70);
	});

	it('should keep a custom decimal separator editable', () => {
		render({ layout: 'panel' }, { decimalSeparator: '·' });
		expect(host().querySelector('app-input')).toBeTruthy();

		fixture.componentInstance.onCustomDecimalSeparatorChange('');
		expect(settingsService.getSettings().decimalSeparator).toBe('·');

		fixture.componentInstance.onDecimalSeparatorChange('.');
		fixture.detectChanges();
		expect(settingsService.getSettings().decimalSeparator).toBe('.');
		expect(host().querySelector('app-input')).toBeNull();
	});

	it('should only offer full screen where the browser has it', () => {
		TestBed.inject(FullscreenService).isSupported.set(false);
		render({ layout: 'panel' });
		expect(host().textContent).not.toContain('Tela cheia');
	});

	it('should restore the defaults', () => {
		render({}, { grayScale: true, fontSize: 30 });
		host().querySelector<HTMLButtonElement>('.reset')?.click();
		expect(settingsService.getSettings()).toEqual(DEFAULT_SETTINGS);
	});
});
