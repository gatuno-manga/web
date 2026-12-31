import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	linkedSignal,
	PLATFORM_ID,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { FullscreenService } from '@core/services/browser/fullscreen.service';
import { MotionService } from '@core/services/theme/motion.service';
import {
	LEXEND_FONT,
	toggledDyslexiaMode,
} from '@features/reading/utils/dyslexia-mode';
import {
	MAX_FONT_SIZE,
	MIN_FONT_SIZE,
} from '@features/reading/utils/font-size';
import { SettingsService } from '@features/user/services/settings.service';
import { ReaderSettings, ReadingTheme } from '@models/settings.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import {
	SelectComponent,
	SelectOption,
} from '@ui/atoms/inputs/select/select.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';

interface Stepper {
	key:
		| 'fontSize'
		| 'lineHeight'
		| 'letterSpacing'
		| 'wordSpacing'
		| 'idleTimeoutSeconds';
	label: string;
	step: number;
	min: number;
	max: number;
	unit?: string;
	description?: string;
}

@Component({
	selector: 'app-reader-settings-form',
	standalone: true,
	imports: [
		FormsModule,
		IconsComponent,
		NgTemplateOutlet,
		SelectComponent,
		SwitchComponent,
		TextInputComponent,
	],
	templateUrl: './reader-settings-form.component.html',
	styleUrls: ['./reader-settings-form.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[class.panel]': "layout() === 'panel'" },
})
export class ReaderSettingsFormComponent {
	private settingsService = inject(SettingsService);
	private platformId = inject(PLATFORM_ID);
	protected fullscreenService = inject(FullscreenService);

	contentType = input<'image' | 'text' | 'document' | 'all'>('all');
	/** `panel` beside the chapter, `page` in the user settings. */
	layout = input<'panel' | 'page'>('page');
	showResetButton = input(true);

	settings = toSignal(this.settingsService.settings$, {
		initialValue: this.settingsService.getSettings(),
	});

	protected isPanel = computed(() => this.layout() === 'panel');
	protected showText = computed(() =>
		['text', 'all'].includes(this.contentType()),
	);
	protected showImage = computed(() => this.contentType() !== 'text');

	protected readonly motion = inject(MotionService);

	protected prefersMoreContrast =
		isPlatformBrowser(this.platformId) &&
		window.matchMedia('(prefers-contrast: more)').matches;

	protected readonly themes: { value: ReadingTheme; label: string }[] = [
		{ value: 'default', label: 'Padrão' },
		{ value: 'sepia', label: 'Sépia' },
		{ value: 'cream', label: 'Creme' },
		{ value: 'high-contrast', label: 'Alto contraste' },
	];

	protected readonly fontFamilyOptions: SelectOption[] = [
		{ value: "'Literata', serif", label: 'Literata' },
		{ value: LEXEND_FONT, label: 'Lexend' },
		{ value: 'system-ui, -apple-system, sans-serif', label: 'Sans Serif' },
		{ value: 'Georgia, serif', label: 'Serif' },
		{ value: 'monospace', label: 'Monospace' },
		{ value: "'Inknut Antiqua', serif", label: 'Inknut Antiqua' },
	];

	protected readonly lineWidthOptions: SelectOption[] = [
		45, 55, 60, 65, 75, 90,
	].map((letters) => ({ value: letters, label: `${letters} letras` }));

	protected readonly textAlignOptions: SelectOption[] = [
		{ value: 'left', label: 'Esquerda' },
		{ value: 'justify', label: 'Justificado' },
		{ value: 'center', label: 'Centro' },
		{ value: 'right', label: 'Direita' },
	];

	protected readonly progressBarOptions: SelectOption[] = [
		{ value: 'bottom', label: 'Embaixo' },
		{ value: 'top', label: 'Em cima' },
	];

	protected readonly asideOptions: SelectOption[] = [
		{ value: 'left', label: 'Esquerda' },
		{ value: 'right', label: 'Direita' },
	];

	protected readonly decimalSeparatorOptions: SelectOption[] = [
		{ value: ',', label: 'Vírgula' },
		{ value: '.', label: 'Ponto' },
		{ value: 'custom', label: 'Personalizado' },
	];

	protected readonly textSteppers: Stepper[] = [
		{
			key: 'fontSize',
			label: 'Tamanho',
			step: 1,
			min: MIN_FONT_SIZE,
			max: MAX_FONT_SIZE,
			unit: ' px',
		},
		{
			key: 'lineHeight',
			label: 'Altura da linha',
			step: 0.1,
			min: 1,
			max: 3,
		},
		{
			key: 'letterSpacing',
			label: 'Entre letras',
			step: 0.5,
			min: -2,
			max: 10,
		},
		{
			key: 'wordSpacing',
			label: 'Entre palavras',
			step: 1,
			min: 0,
			max: 20,
		},
	];

	protected readonly idleStepper: Stepper = {
		key: 'idleTimeoutSeconds',
		label: 'Tempo parado',
		step: 10,
		min: 20,
		max: 300,
		unit: ' segundos',
		description: 'De 20 segundos a 5 minutos',
	};

	private savedSeparator = computed(
		() => this.settings().decimalSeparator || ',',
	);

	protected decimalOption = linkedSignal(() =>
		[',', '.'].includes(this.savedSeparator())
			? this.savedSeparator()
			: 'custom',
	);

	protected customDecimalSeparator = computed(() =>
		[',', '.'].includes(this.savedSeparator()) ? '' : this.savedSeparator(),
	);

	update(settings: Partial<ReaderSettings>): void {
		this.settingsService.updateSettings(settings);
	}

	protected stepperValue({ key }: Stepper): number {
		return this.settings()[key] ?? 0;
	}

	protected formatNumber(value: number): string {
		return value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
	}

	step({ key, step, min, max }: Stepper, direction: 1 | -1): void {
		const next = this.settings()[key] ?? 0;
		this.update({
			[key]: Math.min(
				max,
				Math.max(min, +(next + step * direction).toFixed(1)),
			),
		});
	}

	onDecimalSeparatorChange(value: string): void {
		this.decimalOption.set(value);
		if (value !== 'custom') {
			this.settingsService.setDecimalSeparator(value);
		}
	}

	onCustomDecimalSeparatorChange(value: string): void {
		if (value) {
			this.settingsService.setDecimalSeparator(value);
		}
	}

	toggleGrayScale(): void {
		this.settingsService.toggleGrayScale();
	}

	toggleBrightness(): void {
		this.settingsService.toggleBrightness150();
	}

	toggleContrast(): void {
		this.settingsService.toggleContrast150();
	}

	toggleNightMode(): void {
		this.settingsService.toggleNightMode();
	}

	toggleDyslexiaMode(): void {
		this.update(toggledDyslexiaMode(this.settings()));
	}

	toggleFullscreen(): void {
		this.fullscreenService.toggleFullscreen();
	}

	resetSettings(): void {
		this.settingsService.resetSettings();
	}
}
