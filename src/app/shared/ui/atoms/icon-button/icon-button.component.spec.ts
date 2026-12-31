import { ComponentRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IconButtonComponent } from './icon-button.component';

describe('IconButtonComponent', () => {
	let component: IconButtonComponent;
	let fixture: ComponentFixture<IconButtonComponent>;
	let componentRef: ComponentRef<IconButtonComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [IconButtonComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(IconButtonComponent);
		component = fixture.componentInstance;
		componentRef = fixture.componentRef;
		componentRef.setInput('name', 'close');
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should render button with ghost variant by default', () => {
		const buttonElement = fixture.nativeElement.querySelector('button');
		expect(buttonElement.classList.contains('ghost')).toBe(true);
	});

	it('should answer the click that turns it on, but not a state that was loaded', () => {
		const icon = fixture.nativeElement.querySelector('app-icons');
		const animate = vi.spyOn(icon, 'animate').mockReturnValue(undefined);

		componentRef.setInput('aria-pressed', true);
		fixture.detectChanges();
		expect(animate).not.toHaveBeenCalled();

		componentRef.setInput('aria-pressed', false);
		fixture.detectChanges();
		fixture.nativeElement.querySelector('button').click();
		componentRef.setInput('aria-pressed', true);
		fixture.detectChanges();
		expect(animate).toHaveBeenCalledTimes(1);

		fixture.nativeElement.querySelector('button').click();
		componentRef.setInput('aria-pressed', false);
		fixture.detectChanges();
		componentRef.setInput('aria-pressed', true);
		fixture.detectChanges();
		expect(animate).toHaveBeenCalledTimes(1);
	});

	it('should apply overlay variant when specified', () => {
		componentRef.setInput('variant', 'overlay');
		fixture.detectChanges();
		const buttonElement = fixture.nativeElement.querySelector('button');
		expect(buttonElement.classList.contains('overlay')).toBe(true);
	});

	it('should pass type correctly', () => {
		componentRef.setInput('type', 'submit');
		fixture.detectChanges();
		const buttonElement = fixture.nativeElement.querySelector('button');
		expect(buttonElement.getAttribute('type')).toBe('submit');
	});

	it('should set disabled state', () => {
		componentRef.setInput('disabled', true);
		fixture.detectChanges();
		const buttonElement = fixture.nativeElement.querySelector('button');
		expect(buttonElement.disabled).toBe(true);
	});

	it('should expose ARIA attributes on the button and not on the host', () => {
		componentRef.setInput('aria-label', 'Abrir menu');
		componentRef.setInput('aria-expanded', false);
		componentRef.setInput('aria-controls', 'side-menu');
		fixture.detectChanges();

		const host: HTMLElement = fixture.nativeElement;
		const button = host.querySelector('button');
		expect(button?.getAttribute('aria-label')).toBe('Abrir menu');
		expect(button?.getAttribute('aria-expanded')).toBe('false');
		expect(button?.getAttribute('aria-controls')).toBe('side-menu');
		expect(host.hasAttribute('aria-label')).toBe(false);
	});

	it('should expose the state of a toggle on the button only', () => {
		const host: HTMLElement = fixture.nativeElement;
		const button = host.querySelector('button');
		expect(button?.hasAttribute('aria-pressed')).toBe(false);

		componentRef.setInput('aria-pressed', false);
		fixture.detectChanges();

		expect(button?.getAttribute('aria-pressed')).toBe('false');
		expect(host.hasAttribute('aria-pressed')).toBe(false);
	});
});
