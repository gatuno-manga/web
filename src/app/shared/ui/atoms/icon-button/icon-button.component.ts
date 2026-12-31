import {
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	input,
	signal,
	viewChild,
} from '@angular/core';
import { IconsComponent } from '../icons/icons.component';

@Component({
	selector: 'app-icon-button',
	standalone: true,
	imports: [IconsComponent],
	templateUrl: './icon-button.component.html',
	styleUrl: './icon-button.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	// Os atributos ARIA pertencem ao <button> interno, não ao elemento host.
	host: {
		'[attr.aria-label]': 'null',
		'[attr.aria-expanded]': 'null',
		'[attr.aria-controls]': 'null',
		'[attr.aria-pressed]': 'null',
	},
})
export class IconButtonComponent {
	/** Nome do ícone (obrigatório) */
	name = input.required<string>();

	/** Tipo do botão ('button', 'submit', 'reset') */
	type = input<'button' | 'submit' | 'reset'>('button');

	/** Estado de desabilitado do botão */
	disabled = input<boolean>(false);

	/** Tamanho do ícone (ex: '24px') */
	size = input<string>('24px');

	/** Cor do ícone */
	color = input<string>('currentColor');

	/** Variante visual do botão */
	variant = input<'ghost' | 'overlay' | 'outline'>('ghost');

	/** Formato do botão */
	shape = input<'circle' | 'square'>('circle');

	/** Nome acessível do botão */
	ariaLabel = input<string | null>(null, { alias: 'aria-label' });

	/** Estado do elemento que o botão abre, quando houver */
	ariaExpanded = input<boolean | null>(null, { alias: 'aria-expanded' });

	/** Id do elemento que o botão abre, quando houver */
	ariaControls = input<string | null>(null, { alias: 'aria-controls' });

	/** Estado ligado/desligado, quando o botão é um alternador */
	ariaPressed = input<boolean | null>(null, { alias: 'aria-pressed' });

	/** Ativa o efeito de onda ao clicar */
	hasRipple = input<boolean>(true);

	/** Faz com que o botão fique transparente e só apareça no hover */
	hoverOnly = input<boolean>(false);

	/** Estado interno para gerenciar múltiplos ripples simulâneos */
	ripples = signal<{ x: number; y: number; id: number }[]>([]);
	private rippleId = 0;

	private button =
		viewChild.required<ElementRef<HTMLButtonElement>>('button');

	focus() {
		this.button().nativeElement.focus();
	}

	createRipple(event: MouseEvent) {
		if (!this.hasRipple() || this.disabled()) return;

		const button = event.currentTarget as HTMLElement;
		const rect = button.getBoundingClientRect();

		const x = event.clientX - rect.left;
		const y = event.clientY - rect.top;

		const id = this.rippleId++;
		this.ripples.update((r) => [...r, { x, y, id }]);

		// Remove o ripple após a animação (600ms)
		setTimeout(() => {
			this.ripples.update((r) => r.filter((ripple) => ripple.id !== id));
		}, 600);
	}
}
