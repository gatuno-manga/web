import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { CheckboxComponent } from './checkbox.component';

const THEMES = ['light', 'dark', 'true-dark', 'dracula', 'slate'];

@Component({
	imports: [CheckboxComponent],
	styles: `
		@use 'color';
		@use 'color-definitions' as themes;

		div { @include color.colors(); }
		.light { @include themes.light-definitions(); }
		.dark { @include themes.dark-definitions(); }
		.true-dark { @include themes.true-dark-definitions(); }
		.dracula { @include themes.dracula-definitions(); }
		.slate { @include themes.slate-definitions(); }
	`,
	template: `
		<div [class]="theme">Texto <app-checkbox [indeterminate]="indeterminate" /></div>
	`,
})
class ThemedHostComponent {
	theme = 'light';
	indeterminate = false;
}

describe('CheckboxComponent', () => {
	let component: CheckboxComponent;
	let fixture: ComponentFixture<CheckboxComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [CheckboxComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(CheckboxComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	describe('drawn over the native input', () => {
		const SURFACES = ['--app-background-color', '--secondary-color'];
		let host: ComponentFixture<ThemedHostComponent>;
		let input: HTMLInputElement;
		let box: HTMLElement;

		const render = (state: Partial<ThemedHostComponent> = {}) => {
			host = TestBed.createComponent(ThemedHostComponent);
			Object.assign(host.componentInstance, state);
			document.body.appendChild(host.nativeElement);
			host.detectChanges();
			input = host.nativeElement.querySelector('input');
			box = host.nativeElement.querySelector('.checkmark');
			box.style.transition = 'none';
		};

		afterEach(() => host.nativeElement.remove());

		/** Paints the colours one over the other and reads the pixel back. */
		const luminance = (...colors: string[]) => {
			const context = document
				.createElement('canvas')
				.getContext('2d') as CanvasRenderingContext2D;
			for (const color of colors) {
				context.fillStyle = color;
				context.fillRect(0, 0, 1, 1);
			}
			const [r, g, b] = Array.from(
				context.getImageData(0, 0, 1, 1).data,
				(channel) => {
					const value = channel / 255;
					return value <= 0.04045
						? value / 12.92
						: ((value + 0.055) / 1.055) ** 2.4;
				},
			);
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};

		const contrast = (color: string, surface: string) => {
			const a = luminance(surface, color);
			const b = luminance(surface);
			return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
		};

		for (const name of THEMES) {
			it(`has a border of at least 3:1 in the ${name} theme`, () => {
				render({ theme: name });

				for (const checked of [false, true]) {
					input.checked = checked;
					for (const surface of SURFACES) {
						box.style.outlineColor = `var(${surface})`;
						const style = getComputedStyle(box);

						expect(
							contrast(style.borderTopColor, style.outlineColor),
						)
							.withContext(`${surface}, checked: ${checked}`)
							.toBeGreaterThanOrEqual(3);
					}
				}
			});
		}

		it('can be reached by the keyboard and shows the focus', () => {
			render();
			expect(getComputedStyle(box).outlineStyle).toBe('none');
			input.focus();

			expect(document.activeElement).toBe(input);
			expect(input.matches(':focus-visible')).toBeTrue();
			expect(getComputedStyle(box).outlineStyle).toBe('solid');
			expect(getComputedStyle(box).outlineWidth).toBe('2px');
		});

		it('draws a different mark for each state', () => {
			const mark = () => {
				const style = getComputedStyle(box, '::before');
				return `${style.content} ${style.borderWidth}`;
			};
			render();
			const unchecked = mark();
			input.checked = true;
			const checked = mark();
			host.nativeElement.remove();
			render({ indeterminate: true });

			expect(new Set([unchecked, checked, mark()]).size).toBe(3);
		});

		it('stays in place in a line of text when the state changes', () => {
			const place = () => {
				const line = host.nativeElement
					.querySelector('div')
					.getBoundingClientRect();
				return [
					box.getBoundingClientRect().top - line.top,
					line.height,
				];
			};
			render();
			const unchecked = place();
			input.checked = true;
			const checked = place();
			host.nativeElement.remove();
			render({ indeterminate: true });

			expect(checked).toEqual(unchecked);
			expect(place()).toEqual(unchecked);
		});

		it('looks and stays disabled', () => {
			render();
			const checkbox: CheckboxComponent = host.debugElement.query(
				By.directive(CheckboxComponent),
			).componentInstance;
			checkbox.setDisabledState(true);
			host.detectChanges();
			input.click();

			expect(checkbox.value()).toBeFalse();
			expect(getComputedStyle(box).opacity).toBe('0.5');
		});
	});
});
