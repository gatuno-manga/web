import type { FocusTrap } from '@angular/cdk/a11y';
import { DOCUMENT, NgComponentOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	effect,
	Injector,
	inject,
	viewChild,
} from '@angular/core';
import { BodyScrollService } from '@core/services/browser/body-scroll.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationType } from '@models/notification.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

@Component({
	selector: 'app-overlay-notification',
	standalone: true,
	imports: [NgComponentOutlet, IconsComponent],
	templateUrl: './overlay-notification.component.html',
	styleUrl: './overlay-notification.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverlayNotificationComponent {
	public notificationService = inject(NotificationService);
	private bodyScrollService = inject(BodyScrollService);
	private host = inject<ElementRef<HTMLElement>>(ElementRef);
	private injector = inject(Injector);
	private document = inject(DOCUMENT);
	private modalContent = viewChild<ElementRef<HTMLElement>>('modalContent');

	// Consumindo dados reativos (Signals) do serviço unificado
	modal = this.notificationService.modal;
	protected notices = computed(() => [
		...this.notificationService.overlays(),
		...this.notificationService
			.toasts()
			.map((toast) => ({ ...toast, dismissible: true })),
	]);
	protected toastIcons: Record<NotificationType, string> = {
		success: 'check-circle',
		error: 'x-circle',
		warning: 'alert-triangle',
		info: 'alert-circle',
	};
	private isModalOpen = computed(() => !!this.modal());

	constructor() {
		// Efeito para gerenciar o scroll do body baseado no estado da modal
		effect(() => {
			const isModalOpen = !!this.modal();
			if (isModalOpen) {
				this.bodyScrollService.disableScroll();
			} else {
				this.bodyScrollService.enableScroll();
			}
		});

		effect((onCleanup) => {
			if (!this.isModalOpen()) return;
			onCleanup(this.followVisualViewport());
			onCleanup(this.trapFocus());
		});
	}

	/**
	 * O teclado virtual encolhe só o visual viewport: 100vh continua contando a
	 * área coberta e esconderia os botões do modal.
	 */
	private followVisualViewport(): () => void {
		const viewport = this.document.defaultView?.visualViewport;
		if (!viewport) return () => {};

		const update = () => {
			const { style } = this.host.nativeElement;
			style.setProperty('--visible-height', `${viewport.height}px`);
			style.setProperty('--visible-top', `${viewport.offsetTop}px`);
		};
		update();
		viewport.addEventListener('resize', update);
		viewport.addEventListener('scroll', update);
		return () => {
			viewport.removeEventListener('resize', update);
			viewport.removeEventListener('scroll', update);
		};
	}

	/** Prende o foco no modal e o devolve a quem o abriu ao fechar. */
	private trapFocus(): () => void {
		const { document } = this;
		const opener = document.activeElement as HTMLElement | null;
		let trap: FocusTrap | undefined;
		let closed = false;

		// Import dinâmico: este componente está no bundle inicial.
		import('@angular/cdk/a11y').then(
			({ FocusTrapFactory }) => {
				const content = this.modalContent()?.nativeElement;
				if (closed || !content) return;
				trap = this.injector.get(FocusTrapFactory).create(content);
				if (!content.contains(document.activeElement)) {
					trap.focusInitialElement();
				}
			},
			() => {},
		);

		return () => {
			closed = true;
			trap?.destroy();
			const focused = document.activeElement;
			if (
				!focused ||
				focused === document.body ||
				this.host.nativeElement.contains(focused)
			) {
				opener?.focus?.();
			}
		};
	}

	// Modais com componente próprio têm selects e menus que também usam Esc, e
	// campos que um clique fora perderia; cada um decide como se fecha.
	dismissConfirmation(): void {
		if (!this.modal()?.component) this.notificationService.dismissModal();
	}

	protected dismissNotice(id: string): void {
		this.notificationService.dismissToast(id);
		this.notificationService.dismissOverlay(id);
	}

	/** O tempo só volta a contar sem o ponteiro e sem o foco no aviso. */
	protected resumeDismiss(id: string, card: HTMLElement): void {
		if (card.matches(':hover, :focus-within')) return;
		this.notificationService.resumeDismiss(id);
	}

	onModalButtonClick(callback?: () => void): void {
		this.notificationService.dismissModal();
		callback?.();
	}
}
