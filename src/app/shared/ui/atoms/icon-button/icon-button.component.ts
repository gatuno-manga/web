import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	inject,
	input,
	untracked,
	viewChild,
} from '@angular/core';
import { MotionService } from '@core/services/theme/motion.service';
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

	/** Faz com que o botão fique transparente e só apareça no hover */
	hoverOnly = input<boolean>(false);

	private button =
		viewChild.required<ElementRef<HTMLButtonElement>>('button');

	private icon = viewChild.required('icon', { read: ElementRef });
	private motion = inject(MotionService);
	/** A state that comes from the server is not an answer to the user. */
	protected wasClicked = false;

	constructor() {
		afterRenderEffect(() => {
			const isOn = this.ariaPressed();
			const isAnswer = this.wasClicked;
			this.wasClicked = false;
			if (!isOn || !isAnswer) return;
			if (untracked(this.motion.reduced)) return;
			this.icon().nativeElement.animate(
				{ translate: ['0 0', '0 -5px', '0 0'] },
				{ duration: 250, easing: 'ease-out' },
			);
		});
	}

	focus() {
		this.button().nativeElement.focus();
	}
}
