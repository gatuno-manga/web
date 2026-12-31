import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SharedTestingModule } from '@testing/shared-testing.module';
import type { Mock } from 'vitest';

import { SelectCycleComponent } from './select-cycle.component';

describe('SelectCycleComponent', () => {
	let fixture: ComponentFixture<SelectCycleComponent>;
	let first: Mock;
	let second: Mock;

	const buttons = () => [
		...(fixture.nativeElement as HTMLElement).querySelectorAll('button'),
	];

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [SelectCycleComponent, SharedTestingModule],
		}).compileComponents();

		first = vi.fn().mockName('first');
		second = vi.fn().mockName('second');
		fixture = TestBed.createComponent(SelectCycleComponent);
		fixture.componentRef.setInput('label', 'Modo de exibição');
		fixture.componentRef.setInput('items', [
			{ icon: 'grid', label: 'Grade', checked: first },
			{ icon: 'list', label: 'Lista', checked: second },
		]);
		fixture.componentRef.setInput('select', 0);
		fixture.detectChanges();
	});

	it('offers a named button for each option and marks the chosen one', () => {
		expect(
			buttons().map((button) => [
				button.getAttribute('aria-label'),
				button.getAttribute('aria-pressed'),
			]),
		).toEqual([
			['Grade', 'true'],
			['Lista', 'false'],
		]);
	});

	it('chooses the option that was clicked', () => {
		buttons()[1].click();

		expect(second).toHaveBeenCalledTimes(1);
		expect(first).not.toHaveBeenCalled();
	});

	it('does nothing while disabled', () => {
		fixture.componentRef.setInput('disabled', true);
		fixture.detectChanges();
		buttons()[1].click();

		expect(second).not.toHaveBeenCalled();
	});
});
