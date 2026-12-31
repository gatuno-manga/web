import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { HistoryNotification } from '@models/notification.models';
import { NotificationMenuOrganismComponent } from './notification-menu.organism';

describe('NotificationMenuOrganismComponent', () => {
	let fixture: ComponentFixture<NotificationMenuOrganismComponent>;
	const notificationService = {
		history: signal<Partial<HistoryNotification>[]>([]),
		unreadCount: signal(0),
		markAllAsRead: vi
			.fn()
			.mockName('markAllAsRead')
			.mockImplementation(() =>
				notificationService.history.update((history) =>
					history.map((notif) => ({ ...notif, read: true })),
				),
			),
	};

	const query = <T extends HTMLElement>(selector: string) =>
		(fixture.nativeElement as HTMLElement).querySelector<T>(selector);
	const trigger = () =>
		query<HTMLButtonElement>('app-icon-button button') as HTMLButtonElement;
	const setUnread = (count: number) => {
		notificationService.unreadCount.set(count);
		fixture.detectChanges();
	};

	beforeEach(async () => {
		notificationService.unreadCount.set(0);
		notificationService.history.set([]);
		notificationService.markAllAsRead.mockClear();

		await TestBed.configureTestingModule({
			imports: [NotificationMenuOrganismComponent],
			providers: [
				{ provide: NotificationService, useValue: notificationService },
			],
		}).compileComponents();

		fixture = TestBed.createComponent(NotificationMenuOrganismComponent);
		fixture.detectChanges();
	});

	it('should show no badge when everything is read', () => {
		expect(query('.badge')).toBeNull();
		expect(trigger().getAttribute('aria-label')).toBe('Notificações');
	});

	it('should show the unread count and announce it in the button name', () => {
		setUnread(1);
		expect(query('.badge')?.textContent).toBe('1');
		expect(trigger().getAttribute('aria-label')).toBe(
			'Notificações, 1 não lida',
		);

		setUnread(9);
		expect(query('.badge')?.textContent).toBe('9');
	});

	it('should cap the badge but announce the exact count', () => {
		setUnread(10);
		expect(query('.badge')?.textContent).toBe('9+');
		expect(trigger().getAttribute('aria-label')).toBe(
			'Notificações, 10 não lidas',
		);
	});

	it('should mark all as read when it opens, but still show which ones were new', () => {
		const unread = () =>
			fixture.nativeElement.querySelectorAll('li.unread').length;
		notificationService.history.set([
			{ id: 'new', title: 'Capítulo 120', message: '', read: false },
			{ id: 'old', title: 'Capítulo 119', message: '', read: true },
		]);
		trigger().click();
		fixture.detectChanges();

		expect(trigger().getAttribute('aria-expanded')).toBe('true');
		expect(
			query(`#${trigger().getAttribute('aria-controls')}`),
		).toBeTruthy();
		expect(notificationService.markAllAsRead).toHaveBeenCalledTimes(1);
		expect(unread()).toBe(1);

		trigger().click();
		fixture.detectChanges();
		expect(trigger().getAttribute('aria-expanded')).toBe('false');

		trigger().click();
		fixture.detectChanges();
		expect(unread()).toBe(0);
	});

	it('should close with Escape and return focus to the button', () => {
		document.body.appendChild(fixture.nativeElement);
		trigger().click();
		fixture.detectChanges();

		query('#notification-menu')?.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
		);
		fixture.detectChanges();

		expect(query('#notification-menu')).toBeNull();
		expect(document.activeElement).toBe(trigger());
	});

	it('should close when another part of the page is clicked', () => {
		trigger().click();
		document.body.dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true }),
		);

		expect(fixture.componentInstance.isOpen()).toBe(false);
	});
});
