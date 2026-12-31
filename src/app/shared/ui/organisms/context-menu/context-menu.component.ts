import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	ElementRef,
	effect,
	inject,
	PLATFORM_ID,
	ViewChild,
} from '@angular/core';
import { BodyScrollService } from '@core/services/browser/body-scroll.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ContextMenuService } from './context-menu.service';

@Component({
	selector: 'app-context-menu',
	standalone: true,
	imports: [CommonModule, IconsComponent],
	templateUrl: './context-menu.component.html',
	styleUrl: './context-menu.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContextMenuComponent {
	private contextMenuService = inject(ContextMenuService);
	private bodyScrollService = inject(BodyScrollService);
	private elementRef = inject(ElementRef);
	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);

	state = this.contextMenuService.state;

	@ViewChild('menu') menuElement!: ElementRef<HTMLDivElement>;

	private opener: HTMLElement | null = null;

	constructor() {
		effect(() => {
			if (this.state().visible) {
				// Logic to keep menu within viewport bounds could go here
				// We need to wait for render to get dimensions
				if (isPlatformBrowser(this.platformId)) {
					requestAnimationFrame(() => {
						this.adjustPosition();
						this.takeFocus();
					});
				}
				this.bodyScrollService.disableScroll();
			} else {
				this.returnFocus();
				this.bodyScrollService.enableScroll();
			}
		});

		// Registrado fora do binding do Angular: num app zoneless, um
		// @HostListener dispararia um ciclo de change detection global a
		// cada clique da aplicação, mesmo com o menu fechado.
		if (isPlatformBrowser(this.platformId)) {
			const handler = (event: Event) =>
				this.onDocumentClick(event as MouseEvent);
			document.addEventListener('click', handler);
			document.addEventListener('contextmenu', handler);
			this.destroyRef.onDestroy(() => {
				document.removeEventListener('click', handler);
				document.removeEventListener('contextmenu', handler);
			});
		}
	}

	onDocumentClick(event: MouseEvent) {
		if (
			this.state().visible &&
			!this.elementRef.nativeElement.contains(event.target)
		) {
			this.closeMenu();
		}
	}

	closeMenu() {
		this.returnFocus();
		this.contextMenuService.close();
	}

	onKeydown(event: KeyboardEvent) {
		// O Tab segue o seu caminho, a partir do elemento que abriu o menu.
		if (event.key === 'Tab') {
			this.closeMenu();
			return;
		}

		event.stopPropagation();
		const items = this.menuItems();
		const current = items.indexOf(document.activeElement as HTMLElement);

		switch (event.key) {
			case 'ArrowDown':
				items[(current + 1) % items.length]?.focus();
				break;
			case 'ArrowUp':
				items.at(current > 0 ? current - 1 : -1)?.focus();
				break;
			case 'Home':
				items[0]?.focus();
				break;
			case 'End':
				items.at(-1)?.focus();
				break;
			case 'Escape':
				this.closeMenu();
				break;
			default:
				return;
		}

		event.preventDefault();
	}

	onItemClick(
		event: MouseEvent,
		item: { disabled?: boolean; type?: string; action?: () => void },
	) {
		event.stopPropagation();
		if (item.disabled || item.type === 'separator') return;

		// Antes da ação: um modal aberto por ela guarda o elemento com foco
		// para devolvê-lo ao fechar.
		this.closeMenu();
		item.action?.();
	}

	private menuItems(): HTMLElement[] {
		return Array.from(
			this.menuElement.nativeElement.querySelectorAll<HTMLElement>(
				'[role=menuitem]',
			),
		);
	}

	private takeFocus() {
		if (!this.menuElement || !this.state().visible) return;

		const focused = document.activeElement as HTMLElement | null;
		if (!this.menuElement.nativeElement.contains(focused)) {
			this.opener = focused;
		}
		this.menuItems()[0]?.focus({ preventScroll: true });
	}

	private returnFocus() {
		const menu = this.menuElement?.nativeElement;
		if (!menu?.contains(document.activeElement)) return;

		this.opener?.focus({ preventScroll: true });
		// O menu fica na página até a animação de saída terminar, e o elemento
		// que o abriu pode não aceitar o foco.
		if (menu.contains(document.activeElement)) {
			(document.activeElement as HTMLElement).blur();
		}
	}

	private adjustPosition() {
		if (!this.menuElement) return;

		const menu = this.menuElement.nativeElement;
		const { x, y } = this.state();
		const { innerWidth, innerHeight } = window;
		const { offsetWidth, offsetHeight } = menu;

		let newX = x;
		let newY = y;

		// Check right edge
		if (x + offsetWidth > innerWidth) {
			newX = innerWidth - offsetWidth - 10;
		}

		// Check bottom edge
		if (y + offsetHeight > innerHeight) {
			newY = innerHeight - offsetHeight - 10;
		}

		menu.style.left = `${newX}px`;
		menu.style.top = `${newY}px`;
	}
}
