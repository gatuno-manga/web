import { TestBed } from '@angular/core/testing';
import { TextAreaComponent } from './text-area.component';

describe('TextAreaComponent', () => {
	it('shows the error only after it loses the focus', () => {
		const fixture = TestBed.createComponent(TextAreaComponent);
		fixture.componentRef.setInput('errors', { required: true });
		fixture.detectChanges();
		const error = () =>
			fixture.nativeElement.querySelector('.error-message');
		expect(error()).toBeNull();

		fixture.nativeElement
			.querySelector('textarea')
			.dispatchEvent(new Event('blur'));
		fixture.detectChanges();
		expect(error().textContent).toBe('Este campo é obrigatório');

		fixture.componentRef.setInput('errors', null);
		fixture.detectChanges();
		expect(error()).toBeNull();
	});
});
