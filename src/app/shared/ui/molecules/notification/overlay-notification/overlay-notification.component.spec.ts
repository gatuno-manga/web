import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';

import { OverlayNotificationComponent } from './overlay-notification.component';

describe('OverlayNotificationComponent', () => {
	let component: OverlayNotificationComponent;
	let fixture: ComponentFixture<OverlayNotificationComponent>;
	let notificationService: NotificationService;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [OverlayNotificationComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(OverlayNotificationComponent);
		component = fixture.componentInstance;
		notificationService = TestBed.inject(NotificationService);
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should close modal and execute callback when action button is clicked', () => {
		const callback = jasmine.createSpy('callback');

		notificationService.notify({
			message: 'Tem certeza que deseja continuar?',
			level: 'warning',
			severity: NotificationSeverity.CRITICAL,
			title: 'Confirmação',
			buttons: [{ label: 'Continuar', type: 'primary', callback }],
		});
		fixture.detectChanges();

		const actionButton = fixture.debugElement.query(
			By.css('.modal-footer button'),
		);
		actionButton.triggerEventHandler('click', null);
		fixture.detectChanges();

		expect(callback).toHaveBeenCalled();
		expect(notificationService.modal()).toBeNull();
	});

	it('should close modal when close button X is clicked', () => {
		notificationService.showModal('Falha ao carregar', 'error', 'Erro');
		fixture.detectChanges();

		const closeButton = fixture.debugElement.query(
			By.css('.close-modal-btn'),
		);
		closeButton.triggerEventHandler('click', null);
		fixture.detectChanges();

		expect(notificationService.modal()).toBeNull();
	});

	it('should allow callback to open a new modal after dismissing current one', () => {
		notificationService.notify({
			message: 'Primeiro modal',
			level: 'warning',
			severity: NotificationSeverity.CRITICAL,
			title: 'Primeiro',
			buttons: [
				{
					label: 'Avançar',
					type: 'primary',
					callback: () => {
						notificationService.showModal(
							'Processando operação...',
							'info',
							'Aguarde',
						);
					},
				},
			],
		});
		fixture.detectChanges();

		const actionButton = fixture.debugElement.query(
			By.css('.modal-footer button'),
		);
		actionButton.triggerEventHandler('click', null);
		fixture.detectChanges();

		expect(notificationService.modal()?.title).toBe('Aguarde');
	});

	describe('keyboard', () => {
		let opener: HTMLButtonElement;
		const pressEscape = () =>
			fixture.nativeElement
				.querySelector('.modal-content')
				.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		const focusMoved = async () => {
			for (let i = 0; i < 50 && document.activeElement === opener; i++) {
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		};

		beforeEach(() => {
			opener = document.createElement('button');
			document.body.append(opener);
			opener.focus();
		});

		afterEach(() => opener.remove());

		it('should move the focus into the modal and give it back on Escape', async () => {
			notificationService.showModal('Mensagem', 'info', 'Título');
			fixture.detectChanges();
			await focusMoved();
			expect(
				fixture.nativeElement
					.querySelector('.modal-content')
					.contains(document.activeElement),
			).toBeTrue();

			pressEscape();
			fixture.detectChanges();

			expect(notificationService.modal()).toBeNull();
			expect(document.activeElement).toBe(opener);
		});

		it('should leave Escape to modals with their own component', () => {
			@Component({ template: '<button type="button">Ok</button>' })
			class CustomModalComponent {}
			notificationService.notify({
				message: '',
				level: 'custom',
				severity: NotificationSeverity.CRITICAL,
				component: CustomModalComponent,
				componentData: {},
			});
			fixture.detectChanges();

			pressEscape();

			expect(notificationService.modal()).not.toBeNull();
		});
	});
});
