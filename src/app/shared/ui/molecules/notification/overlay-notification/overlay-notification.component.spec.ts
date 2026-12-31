import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';

import { OverlayNotificationComponent } from './overlay-notification.component';

@Component({ template: '<button type="button">Ok</button>' })
class CustomModalComponent {}

describe('OverlayNotificationComponent', () => {
	let component: OverlayNotificationComponent;
	let fixture: ComponentFixture<OverlayNotificationComponent>;
	let notificationService: NotificationService;

	const openCustomModal = () => {
		notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: CustomModalComponent,
			componentData: {},
		});
		fixture.detectChanges();
	};
	const clickOutside = () =>
		fixture.nativeElement.querySelector('.modal-backdrop').click();

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [OverlayNotificationComponent],
			providers: [provideHttpClient(), provideHttpClientTesting()],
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

	it('should close a modal with its own component when close button X is clicked', () => {
		openCustomModal();

		fixture.debugElement
			.query(By.css('.close-modal-btn'))
			.triggerEventHandler('click', null);

		expect(notificationService.modal()).toBeNull();
	});

	it('should cancel a confirmation on a click outside, without confirming it', () => {
		const confirm = jasmine.createSpy('confirm');
		notificationService.notify({
			message: '',
			level: 'warning',
			severity: NotificationSeverity.CRITICAL,
			buttons: [{ label: 'Apagar', type: 'danger', callback: confirm }],
		});
		fixture.detectChanges();

		clickOutside();

		expect(notificationService.modal()).toBeNull();
		expect(confirm).not.toHaveBeenCalled();
	});

	it('should keep a modal with its own component on a click outside, so typed text is not lost', () => {
		openCustomModal();

		clickOutside();

		expect(notificationService.modal()).not.toBeNull();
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
			openCustomModal();

			pressEscape();

			expect(notificationService.modal()).not.toBeNull();
		});
	});

	describe('toasts', () => {
		const cards = () => [
			...fixture.nativeElement.querySelectorAll(
				'.toast:not(.toast-leave)',
			),
		];
		const wait = (time: number) => {
			jasmine.clock().tick(time);
			fixture.detectChanges();
		};

		beforeEach(() => {
			jasmine.clock().install();
			document.body.append(fixture.nativeElement);
		});

		afterEach(() => jasmine.clock().uninstall());

		it('should close alone, and later when it tells about a failure', () => {
			notificationService.success('Salvo');
			notificationService.error(
				'Confira a internet.',
				'Não deu para salvar',
			);
			fixture.detectChanges();
			expect(cards().length).toBe(2);

			wait(3000);
			expect(cards().length).toBe(1);
			expect(cards()[0].getAttribute('role')).toBe('alert');
			expect(cards()[0].textContent).toContain('Não deu para salvar');

			wait(2000);
			expect(cards().length).toBe(0);
		});

		it('should not disappear while it has the pointer or the focus', () => {
			notificationService.success('Salvo');
			fixture.detectChanges();
			const [card] = cards();

			card.dispatchEvent(new PointerEvent('pointerenter'));
			card.querySelector('button').focus();
			wait(10000);
			card.dispatchEvent(new PointerEvent('pointerleave'));
			wait(10000);
			expect(cards().length).toBe(1);

			card.querySelector('button').blur();
			wait(3000);
			expect(cards().length).toBe(0);
		});
	});
});
