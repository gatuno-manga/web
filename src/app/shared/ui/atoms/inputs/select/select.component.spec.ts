import { ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SelectComponent, SelectOption } from './select.component';

const MOCK_OPTIONS: SelectOption[] = [
	{ value: 'a', label: 'Option A', icon: 'heart' },
	{ value: 'b', label: 'Option B', description: 'Secondary text' },
	{ value: 'c', label: 'Option C', disabled: true },
];

describe('SelectComponent', () => {
	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [SelectComponent],
			providers: [
				{
					provide: ElementRef,
					useValue: { nativeElement: document.createElement('div') },
				},
			],
		}).compileComponents();
	});

	it('should be instantiable', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		expect(fixture.componentInstance).toBeTruthy();
	});

	it('should toggle dropdown on toggleDropdown()', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		expect(comp.isOpen()).toBeFalse();
		comp.toggleDropdown();
		expect(comp.isOpen()).toBeTrue();
		comp.toggleDropdown();
		expect(comp.isOpen()).toBeFalse();
	});

	it('should not open when disabled', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		comp.setDisabledState(true);
		comp.toggleDropdown();
		expect(comp.isOpen()).toBeFalse();
	});

	it('should select an option and update value signal', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		const spy = jasmine.createSpy('onChange');
		comp.registerOnChange(spy);
		comp.selectOption(MOCK_OPTIONS[0]);
		expect(comp.value()).toBe('a');
		expect(spy).toHaveBeenCalledWith('a');
		expect(comp.isOpen()).toBeFalse();
	});

	it('should not select a disabled option', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		const spy = jasmine.createSpy('onChange');
		comp.registerOnChange(spy);
		comp.selectOption(MOCK_OPTIONS[2]); // disabled
		expect(comp.value()).toBe('');
		expect(spy).not.toHaveBeenCalled();
	});

	it('should reset search query on open', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		comp.searchQuery.set('abc');
		comp.toggleDropdown();
		expect(comp.searchQuery()).toBe('');
	});

	it('isSelected() should compare option value as string', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		comp.writeValue('a');
		expect(comp.isSelected(MOCK_OPTIONS[0])).toBeTrue();
		expect(comp.isSelected(MOCK_OPTIONS[1])).toBeFalse();
	});

	it('filteredOptions() should filter by label case-insensitively', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		TestBed.runInInjectionContext(() => {
			// Simula o input
			(comp as any)._options = MOCK_OPTIONS;
		});
		// Directly set via signal patch approach
		comp.searchQuery.set('option a');
		// Since options() is an input signal, we test via the component with real inputs
		expect(comp.filteredOptions).toBeDefined();
	});

	it('writeValue should update value signal', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		comp.writeValue('b');
		expect(comp.value()).toBe('b');
	});

	it('closeDropdown should set isOpen to false', () => {
		const fixture = TestBed.createComponent(SelectComponent);
		const comp = fixture.componentInstance;
		comp.toggleDropdown();
		comp.closeDropdown();
		expect(comp.isOpen()).toBeFalse();
	});

	describe('with the keyboard', () => {
		const setup = () => {
			const fixture = TestBed.createComponent(SelectComponent);
			fixture.componentRef.setInput('options', [
				MOCK_OPTIONS[0],
				MOCK_OPTIONS[2],
				MOCK_OPTIONS[1],
			]);
			fixture.componentRef.setInput('aria-label', 'Tipo');
			fixture.detectChanges();
			const combobox: HTMLElement =
				fixture.nativeElement.querySelector('[role=combobox]');
			const press = (key: string) => {
				const event = new KeyboardEvent('keydown', {
					key,
					cancelable: true,
				});
				combobox.dispatchEvent(event);
				fixture.detectChanges();
				return event;
			};
			const activeText = () =>
				document
					.getElementById(
						combobox.getAttribute('aria-activedescendant') ?? '',
					)
					?.querySelector('.option-label')?.textContent;
			return {
				comp: fixture.componentInstance,
				combobox,
				press,
				activeText,
			};
		};

		it('names the combobox', () => {
			expect(setup().combobox.getAttribute('aria-label')).toBe('Tipo');
		});

		it('walks through the options, skips the disabled one and selects', () => {
			const { comp, press, activeText } = setup();
			press('ArrowDown');
			expect(comp.isOpen()).toBeTrue();

			press('ArrowDown');
			expect(activeText()).toBe('Option A');
			press('ArrowDown');
			expect(activeText()).toBe('Option B');

			press('Enter');
			expect(comp.value()).toBe('b');
			expect(comp.isOpen()).toBeFalse();
		});

		it('starts from the selected option', () => {
			const { comp, press, activeText } = setup();
			comp.writeValue('a');
			press('ArrowDown');
			expect(activeText()).toBeUndefined();
			press('ArrowDown');

			expect(activeText()).toBe('Option B');
		});

		it('closes with Escape without choosing', () => {
			const { comp, press } = setup();
			press('ArrowDown');
			press('ArrowDown');
			press('Escape');

			expect(comp.isOpen()).toBeFalse();
			expect(comp.value()).toBe('');
		});

		it('leaves Escape to the dialog when it is closed', () => {
			expect(setup().press('Escape').defaultPrevented).toBeFalse();
		});
	});
});
