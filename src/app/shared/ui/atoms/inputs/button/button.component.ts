import { NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	input,
	viewChild,
} from '@angular/core';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

export type ButtonVariant = 'primary' | 'outline' | 'text';
export type ButtonTone = 'primary' | 'neutral';
/** `atom` follows the Botão component of the design system. */
export type ButtonAppearance = 'classic' | 'atom';
export type ButtonRounded = 'none' | 'small' | 'medium' | 'large' | 'full';
export type ButtonFill = 'full' | 'border' | 'none';
export type ButtonRadio = 'square' | 'normal';
export type ButtonPadding = 'none' | 'normal';

@Component({
	selector: 'app-button',
	imports: [IconsComponent, NgTemplateOutlet],
	templateUrl: './button.component.html',
	styleUrl: './button.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ButtonComponent {
	buttonRef = viewChild<ElementRef<HTMLButtonElement>>('button');

	id = input<string>();
	type = input<'button' | 'submit' | 'reset'>('button');
	variant = input<ButtonVariant>('primary');
	tone = input<ButtonTone>('primary');
	appearance = input<ButtonAppearance>('classic');
	rounded = input<ButtonRounded>('full');
	fill = input<ButtonFill>('full');
	radio = input<ButtonRadio>('normal');
	padding = input<ButtonPadding>('normal');
	rightIcon = input<string | null>(null);
	leftIcon = input<string | null>(null);
	disabled = input<boolean>(false);
	/** Looks disabled but still takes focus and clicks, so the form can say what is missing. */
	softDisabled = input<boolean>(false);

	buttonClass = computed(() => {
		return `btn-${this.variant()} tone-${this.tone()} look-${this.appearance()} rounded-${this.rounded()} fill-${this.fill()} padding-${this.padding()} radio-${this.radio()}`;
	});
}
