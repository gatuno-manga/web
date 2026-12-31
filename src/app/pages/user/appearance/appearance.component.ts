import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	OnDestroy,
	OnInit,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LocalStorageService } from '@core/services/storage/local-storage.service';
import { LanguageService } from '@core/services/theme/language.service';
import {
	MotionPreference,
	MotionService,
} from '@core/services/theme/motion.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsRowComponent } from '@features/user/components/settings-row/settings-row.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { SettingsService } from '@features/user/services/settings.service';
import {
	BookListSettings,
	DEFAULT_BOOK_LIST_SETTINGS,
	ReaderSettings,
} from '@models/settings.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import { ThemePickerComponent } from '@ui/molecules/theme-picker/theme-picker.component';

@Component({
	selector: 'app-appearance',
	standalone: true,
	imports: [
		FormsModule,
		IconsComponent,
		SelectComponent,
		SettingsPageComponent,
		SettingsRowComponent,
		SettingsSectionComponent,
		ThemePickerComponent,
	],
	templateUrl: './appearance.component.html',
	styleUrl: './appearance.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppearanceComponent implements OnInit, OnDestroy {
	private readonly localStorage = inject(LocalStorageService);
	private readonly settingsService = inject(SettingsService);
	public readonly languageService = inject(LanguageService);
	protected readonly motion = inject(MotionService);

	isListView = input<boolean>(false);

	bookSettings = signal<BookListSettings>(DEFAULT_BOOK_LIST_SETTINGS);
	readerSettings = signal<ReaderSettings>(this.settingsService.getSettings());

	decimalSeparatorOptions = [
		{ value: ',', label: 'Vírgula (,)' },
		{ value: '.', label: 'Ponto (.)' },
		{ value: 'custom', label: 'Personalizado' },
	];

	customDecimalSeparator = '';
	isCustomDecimal = false;

	languageOptions = computed(() =>
		this.languageService.languages().map((lang) => ({
			value: lang.code,
			label: lang.name,
		})),
	);

	readonly motionOptions = [
		{ value: 'auto', label: 'Seguir o aparelho' },
		{ value: 'reduced', label: 'Reduzidas' },
		{ value: 'full', label: 'Completas' },
	];
	readonly listModeOptions = [
		{ value: 'pagination', label: 'Páginas' },
		{ value: 'infinite-scroll', label: 'Rolagem contínua' },
	];
	readonly limitRange = { min: 1, max: 100 };
	private repeatTimer?: ReturnType<typeof setTimeout>;

	ngOnInit() {
		const saved =
			this.localStorage.get<BookListSettings>('book-list-settings');
		if (saved) {
			this.bookSettings.set(saved);
		}
		this.refreshReaderSettings();
	}

	ngOnDestroy() {
		this.stopRepeating();
	}

	private refreshReaderSettings() {
		const settings = this.settingsService.getSettings();
		this.readerSettings.set(settings);
		const currentSeparator = settings.decimalSeparator || ',';
		if (currentSeparator !== ',' && currentSeparator !== '.') {
			this.isCustomDecimal = true;
			this.customDecimalSeparator = currentSeparator;
		} else {
			this.isCustomDecimal = false;
			this.customDecimalSeparator = '';
		}
	}

	get selectedDecimalOption() {
		if (this.isCustomDecimal) return 'custom';
		return this.readerSettings().decimalSeparator || ',';
	}

	onDecimalSeparatorChange(value: string) {
		if (value === 'custom') {
			this.isCustomDecimal = true;
		} else {
			this.isCustomDecimal = false;
			this.settingsService.setDecimalSeparator(value);
			this.refreshReaderSettings();
		}
	}

	onCustomDecimalSeparatorChange(value: string) {
		this.customDecimalSeparator = value;
		if (this.isCustomDecimal && value) {
			this.settingsService.setDecimalSeparator(value);
			this.readerSettings.set(this.settingsService.getSettings());
		}
	}

	onMotionChange(value: string) {
		this.motion.setPreference(value as MotionPreference);
	}

	onModeChange(value: string) {
		this.updateBookSettings({
			listMode: value as BookListSettings['listMode'],
		});
	}

	changeLimit(step: number) {
		const { min, max } = this.limitRange;
		const limit = this.bookSettings().limit + step;
		this.updateBookSettings({
			limit: Math.min(max, Math.max(min, limit)),
		});
	}

	/** Holding the button walks through the range, as from 24 to 100 it is 76 clicks. */
	startRepeating(step: number) {
		const repeat = () => {
			this.changeLimit(step);
			this.repeatTimer = setTimeout(repeat, 80);
		};
		this.stopRepeating();
		this.repeatTimer = setTimeout(repeat, 400);
	}

	stopRepeating() {
		clearTimeout(this.repeatTimer);
	}

	private updateBookSettings(settings: Partial<BookListSettings>) {
		this.bookSettings.update((curr) => {
			const newValue = { ...curr, ...settings };
			this.localStorage.set('book-list-settings', newValue);
			return newValue;
		});
	}
}
