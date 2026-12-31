import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TextInputComponent } from './text-input.component';

describe('TextInputComponent', () => {
	let component: TextInputComponent;
	let fixture: ComponentFixture<TextInputComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [TextInputComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(TextInputComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('shows the error of a floating field only after it loses the focus', () => {
		fixture.componentRef.setInput('errors', { required: true });
		fixture.detectChanges();
		const error = () =>
			fixture.nativeElement.querySelector('.error-message');
		expect(error()).toBeNull();

		fixture.nativeElement
			.querySelector('input')
			.dispatchEvent(new Event('blur'));
		fixture.detectChanges();
		expect(error().textContent).toBe('Este campo é obrigatório');

		fixture.componentRef.setInput('errors', {
			minlength: { requiredLength: 3, actualLength: 1 },
		});
		fixture.detectChanges();
		expect(error().textContent).toBe('Não pode ser menor que 3 caracteres');
	});

	it('ties the error to the outlined field only after it is touched', () => {
		fixture.componentRef.setInput('appearance', 'outlined');
		fixture.componentRef.setInput('id', 'email');
		fixture.componentRef.setInput('errors', { required: true });
		fixture.detectChanges();
		const input: HTMLInputElement =
			fixture.nativeElement.querySelector('input');
		expect(input.hasAttribute('aria-invalid')).toBeFalse();

		fixture.componentRef.setInput('touched', true);
		fixture.detectChanges();

		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(input.getAttribute('aria-describedby')).toContain('email-error');
	});
});
