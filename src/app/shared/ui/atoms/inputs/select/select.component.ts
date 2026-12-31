import { ConnectionPositionPair, OverlayModule } from '@angular/cdk/overlay';
import {
	ChangeDetectionStrategy,
	ChangeDetectorRef,
	Component,
	computed,
	ElementRef,
	forwardRef,
	inject,
	input,
	output,
	signal,
} from '@angular/core';
import {
	ControlValueAccessor,
	FormsModule,
	NG_VALUE_ACCESSOR,
} from '@angular/forms';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

export type SelectOption = {
	value: string | number | boolean;
	label: string;
	/** Ícone opcional exibido ao lado do label (usando app-icons) */
	icon?: string;
	/** Imagem (URL) exibida ao lado do label (ex: bandeiras) */
	imageUrl?: string;
	/** Texto secundário exibido abaixo do label */
	description?: string;
	/** Desabilita a opção individualmente */
	disabled?: boolean;
};

let nextListId = 0;

export type SelectSize = 'sm' | 'md' | 'lg';

@Component({
	selector: 'app-select',
	standalone: true,
	imports: [IconsComponent, FormsModule, OverlayModule],
	templateUrl: './select.component.html',
	styleUrls: ['./select.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: NG_VALUE_ACCESSOR,
			useExisting: forwardRef(() => SelectComponent),
			multi: true,
		},
	],
	host: {
		'[class.select-open]': 'isOpen()',
		'[attr.data-size]': 'size()',
		// O nome acessível pertence ao combobox interno, não ao elemento host.
		'[attr.aria-label]': 'null',
	},
})
export class SelectComponent implements ControlValueAccessor {
	placeholder = input<string>('Selecione uma opção');
	label = input<string | null>(null);
	options = input<SelectOption[]>([]);
	name = input<string>('');
	searchable = input<boolean>(false);
	leftIcon = input<string | null>(null);
	chevronIcon = input<string>('chevron-down');
	size = input<SelectSize>('md');
	ariaLabel = input<string | null>(null, { alias: 'aria-label' });
	dropdownPosition = input<'bottom' | 'top'>('bottom');

	valueChange = output<string>();
	change = output<string>();

	value = signal<string>('');
	isOpen = signal<boolean>(false);
	isDisabled = signal<boolean>(false);

	searchQuery = signal<string>('');

	protected readonly listId = `select-list-${nextListId++}`;
	/** The list slides from the field, which is below it near the end of the screen. */
	protected readonly opensUp = signal(false);
	protected readonly activeIndex = signal<number>(-1);
	protected readonly activeOptionId = computed(() =>
		this.isOpen() && this.activeIndex() >= 0
			? `${this.listId}-${this.activeIndex()}`
			: null,
	);

	positions = [
		new ConnectionPositionPair(
			{ originX: 'start', originY: 'bottom' },
			{ overlayX: 'start', overlayY: 'top' },
			0,
			4, // offset Y
		),
		new ConnectionPositionPair(
			{ originX: 'start', originY: 'top' },
			{ overlayX: 'start', overlayY: 'bottom' },
			0,
			-4,
		),
	];

	filteredOptions = computed(() => {
		const query = this.searchQuery().toLowerCase();
		if (!query) return this.options();
		return this.options().filter((opt) =>
			opt.label.toLowerCase().includes(query),
		);
	});

	selectedOption = computed(() =>
		this.options().find((opt) => String(opt.value) === this.value()),
	);

	hasValue = computed(() => !!this.value());

	private host = inject(ElementRef<HTMLElement>);
	private cdr = inject(ChangeDetectorRef);

	private onChange: (value: string) => void = () => {};
	private onTouched: () => void = () => {};

	writeValue(value: string): void {
		this.value.set(value || '');
		this.cdr.markForCheck();
	}

	registerOnChange(fn: (value: string) => void): void {
		this.onChange = fn;
	}

	registerOnTouched(fn: () => void): void {
		this.onTouched = fn;
	}

	setDisabledState(isDisabled: boolean): void {
		this.isDisabled.set(isDisabled);
	}

	toggleDropdown(): void {
		if (this.isDisabled()) return;
		const next = !this.isOpen();
		this.isOpen.set(next);
		if (next) {
			this.searchQuery.set('');
			this.activeIndex.set(-1);
			this.onTouched();
		}
	}

	onKeydown(event: KeyboardEvent): void {
		const isOpen = this.isOpen();
		const active = this.filteredOptions()[this.activeIndex()];

		switch (event.key) {
			case 'Enter':
			case ' ':
				if (isOpen && active) this.selectOption(active);
				else this.toggleDropdown();
				break;
			case 'ArrowDown':
			case 'ArrowUp':
				if (isOpen) this.moveActive(event.key === 'ArrowDown' ? 1 : -1);
				else this.toggleDropdown();
				break;
			case 'Escape':
				if (!isOpen) return;
				this.closeDropdown();
				break;
			case 'Tab':
				this.closeDropdown();
				return;
			default:
				return;
		}

		event.preventDefault();
		event.stopPropagation();
	}

	onSearchKeydown(event: KeyboardEvent): void {
		if (event.key !== ' ') this.onKeydown(event);
	}

	private moveActive(step: 1 | -1): void {
		const options = this.filteredOptions();
		let index = this.activeIndex();
		if (index < 0) {
			index = options.findIndex((option) => this.isSelected(option));
		}
		if (index < 0 && step === -1) index = options.length;
		do index += step;
		while (options[index]?.disabled);
		if (!options[index]) return;

		this.activeIndex.set(index);
		document
			.getElementById(`${this.listId}-${index}`)
			?.scrollIntoView({ block: 'nearest' });
	}

	selectOption(option: SelectOption): void {
		if (option.disabled) return;
		const val = String(option.value);
		this.value.set(val);
		this.onChange(val);
		this.valueChange.emit(val);
		this.change.emit(val);
		this.host.nativeElement.dispatchEvent(
			new CustomEvent('change', { detail: val, bubbles: true }),
		);
		this.isOpen.set(false);
	}

	selectedLabel = computed(
		() => this.selectedOption()?.label ?? this.placeholder(),
	);

	closeDropdown(): void {
		this.isOpen.set(false);
	}

	onSearchInput(event: Event) {
		this.activeIndex.set(-1);
		event.stopPropagation();
	}

	iconSize(): string {
		const map: Record<SelectSize, string> = {
			sm: '14px',
			md: '16px',
			lg: '18px',
		};
		return map[this.size()];
	}

	isSelected(option: SelectOption): boolean {
		return String(option.value) === this.value();
	}
}
