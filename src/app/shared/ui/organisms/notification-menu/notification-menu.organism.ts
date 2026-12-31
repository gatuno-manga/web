import {
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	HostListener,
	inject,
	signal,
	viewChild,
} from '@angular/core';
import { NotificationService } from '@core/services/notification/notification.service';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';

const MAX_BADGE_COUNT = 9;

@Component({
	selector: 'app-notification-menu',
	standalone: true,
	imports: [IconButtonComponent],
	templateUrl: './notification-menu.organism.html',
	styleUrl: './notification-menu.organism.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationMenuOrganismComponent {
	private notificationService = inject(NotificationService);
	private elementRef = inject(ElementRef);

	isOpen = signal(false);

	notifications = this.notificationService.history;
	unreadCount = this.notificationService.unreadCount;

	readonly menuId = 'notification-menu';
	private trigger = viewChild.required<IconButtonComponent>('trigger');

	badgeText = computed(() =>
		this.unreadCount() > MAX_BADGE_COUNT
			? `${MAX_BADGE_COUNT}+`
			: `${this.unreadCount()}`,
	);

	triggerLabel = computed(() => {
		const count = this.unreadCount();
		if (count === 0) return 'Notificações';
		return `Notificações, ${count} ${count === 1 ? 'não lida' : 'não lidas'}`;
	});

	/** Não lidas quando o menu abriu: seguem marcadas até ele fechar. */
	protected seenNow = signal<ReadonlySet<string>>(new Set());

	toggleMenu() {
		if (this.isOpen()) {
			this.close();
			return;
		}
		const unread = this.notifications().filter((notif) => !notif.read);
		this.seenNow.set(new Set(unread.map((notif) => notif.id)));
		if (unread.length > 0) this.notificationService.markAllAsRead();
		this.isOpen.set(true);
	}

	close() {
		this.isOpen.set(false);
	}

	closeWithKeyboard() {
		if (!this.isOpen()) return;
		this.close();
		this.trigger().focus();
	}

	@HostListener('document:pointerdown', ['$event'])
	onPointerDown(event: PointerEvent) {
		if (!this.elementRef.nativeElement.contains(event.target)) {
			this.close();
		}
	}
}
