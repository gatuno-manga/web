import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SwitchComponent } from './switch.component';

@Component({
	imports: [SwitchComponent],
	template: `
		<app-switch
			aria-label="Pública"
			[value]="value()"
			[disabled]="disabled()"
			(valueChange)="value.set($event)"
		/>
		<app-switch class="with-text">Avisar</app-switch>
	`,
})
class HostComponent {
	value = signal(false);
	disabled = signal(false);
}

describe('SwitchComponent', () => {
	let fixture: ComponentFixture<HostComponent>;
	let input: HTMLInputElement;

	beforeEach(() => {
		fixture = TestBed.createComponent(HostComponent);
		document.body.appendChild(fixture.nativeElement);
		fixture.detectChanges();
		input = fixture.nativeElement.querySelector('input');
	});

	it('can be reached by the keyboard', () => {
		input.focus();

		expect(document.activeElement).toBe(input);
		expect(getComputedStyle(input).display).not.toBe('none');
		expect(getComputedStyle(input).visibility).toBe('visible');
	});

	it('is a switch named by aria-label, and only the control has the name', () => {
		expect(input.getAttribute('role')).toBe('switch');
		expect(input.getAttribute('aria-label')).toBe('Pública');
		expect(
			fixture.nativeElement
				.querySelector('app-switch')
				.hasAttribute('aria-label'),
		).toBe(false);
	});

	it('is named by the projected text when there is no aria-label', () => {
		const other: HTMLInputElement =
			fixture.nativeElement.querySelector('.with-text input');

		expect(other.hasAttribute('aria-label')).toBe(false);
		expect(other.labels?.[0].textContent?.trim()).toBe('Avisar');
	});

	it('tells the new value', () => {
		input.click();

		expect(fixture.componentInstance.value()).toBe(true);
	});

	it('does not change while disabled', () => {
		fixture.componentInstance.disabled.set(true);
		fixture.detectChanges();
		input.click();

		expect(fixture.componentInstance.value()).toBe(false);
	});
});
