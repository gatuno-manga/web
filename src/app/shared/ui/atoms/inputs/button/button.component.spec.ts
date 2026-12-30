import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ButtonComponent } from './button.component';

describe('ButtonComponent', () => {
	let component: ButtonComponent;
	let fixture: ComponentFixture<ButtonComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [ButtonComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(ButtonComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('keeps taking clicks when only soft disabled', () => {
		const click = jasmine.createSpy('click');
		fixture.nativeElement.addEventListener('click', click);
		fixture.componentRef.setInput('softDisabled', true);
		fixture.detectChanges();
		const button: HTMLButtonElement =
			fixture.nativeElement.querySelector('button');

		button.click();

		expect(button.getAttribute('aria-disabled')).toBe('true');
		expect(click).toHaveBeenCalledTimes(1);
	});
});
