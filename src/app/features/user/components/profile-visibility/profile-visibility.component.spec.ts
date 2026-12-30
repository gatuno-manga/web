import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NotificationService } from '@core/services/notification/notification.service';
import { ProfileVisibilityService } from '@features/user/services/profile-visibility.service';
import { of, Subject, throwError } from 'rxjs';
import { ProfileVisibilityComponent } from './profile-visibility.component';

describe('ProfileVisibilityComponent', () => {
	let fixture: ComponentFixture<ProfileVisibilityComponent>;
	const service = jasmine.createSpyObj<ProfileVisibilityService>(
		'ProfileVisibilityService',
		['getItems', 'setPublic'],
	);
	const notifications = jasmine.createSpyObj<NotificationService>(
		'NotificationService',
		['success', 'error'],
	);

	const createItems = (count: number) =>
		Array.from({ length: count }, (_, i) => ({
			id: `i${i}`,
			title: `Item ${i}`,
			detail: '1 livro',
			imageUrl: null,
			isPublic: false,
		}));
	const switches = () =>
		Array.from(
			fixture.nativeElement.querySelectorAll('app-switch input'),
		) as HTMLInputElement[];
	const create = async () => {
		fixture = TestBed.createComponent(ProfileVisibilityComponent);
		fixture.componentRef.setInput('userId', 'u1');
		await fixture.whenStable();
	};

	beforeEach(() => {
		notifications.error.calls.reset();
		service.getItems.and.callFake((kind) =>
			of(kind === 'collections' ? createItems(12) : []),
		);
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				provideRouter([]),
				{ provide: ProfileVisibilityService, useValue: service },
				{ provide: NotificationService, useValue: notifications },
			],
		});
	});

	it('names each switch by its item', async () => {
		await create();

		expect(switches()[0].getAttribute('aria-label')).toBe(
			'Mostrar no perfil: Item 0, 1 livro',
		);
	});

	it('shows ten items and then all', async () => {
		await create();
		expect(switches().length).toBe(10);

		fixture.nativeElement.querySelector('.more').click();
		await fixture.whenStable();
		expect(switches().length).toBe(12);
	});

	it('goes back when the API refuses the change', async () => {
		const answer = new Subject<unknown>();
		service.setPublic.and.returnValue(answer);
		await create();
		switches()[0].click();
		await fixture.whenStable();
		expect(switches()[0].checked).toBeTrue();

		answer.error(new Error('500'));
		await new Promise((resolve) => setTimeout(resolve));
		await fixture.whenStable();

		expect(service.setPublic).toHaveBeenCalledWith(
			'collections',
			'i0',
			true,
		);
		expect(switches()[0].checked).toBeFalse();
		expect(notifications.error).toHaveBeenCalled();
	});

	it('does not call a list empty when it could not load', async () => {
		service.getItems.and.callFake((kind) =>
			kind === 'collections'
				? throwError(() => new Error('500'))
				: of([]),
		);
		await create();
		const text = fixture.nativeElement.textContent;

		expect(text).toContain('Não foi possível carregar esta lista');
		expect(text).not.toContain('Você ainda não criou nenhuma coleção');
		expect(text).toContain('Você ainda não salvou nenhuma página');
	});
});
