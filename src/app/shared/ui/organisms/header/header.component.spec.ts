import { Location } from '@angular/common';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { BookService } from '@features/books/services/book.service';
import { UserService } from '@features/user/services/user.service';
import { of } from 'rxjs';
import { HeaderComponent } from './header.component';

describe('HeaderComponent', () => {
	let component: HeaderComponent;
	let fixture: ComponentFixture<HeaderComponent>;
	const mockLocation = { back: vi.fn().mockName('back') };
	const mockUserTokenService = {
		hasValidAccessTokenSignal: signal(true),
		isAdminSignal: signal(true),
		userIdSignal: signal<string | null>(null),
	};
	const mockUserService = {
		profileSignal: signal<{
			profileImageUrl?: string;
		} | null>(null),
	};
	const mockBookService = {
		getBooks: vi
			.fn()
			.mockName('getBooks')
			.mockReturnValue(of({ data: [] })),
	};

	beforeEach(async () => {
		mockUserTokenService.hasValidAccessTokenSignal.set(true);
		mockUserService.profileSignal.set({ profileImageUrl: 'test-url' });
		await TestBed.configureTestingModule({
			imports: [HeaderComponent],
			providers: [
				provideRouter([]),
				provideHttpClientTesting(),
				{ provide: Location, useValue: mockLocation },
				{ provide: UserTokenService, useValue: mockUserTokenService },
				{ provide: UserService, useValue: mockUserService },
				{ provide: BookService, useValue: mockBookService },
			],
		}).compileComponents();

		fixture = TestBed.createComponent(HeaderComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	const query = <T extends Element>(selector: string) =>
		(fixture.nativeElement as HTMLElement).querySelector<T>(selector);

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('backPage should call location.back', () => {
		component.backPage();
		expect(mockLocation.back).toHaveBeenCalled();
	});

	it('isLoggedIn/isAdmin rely on services', () => {
		expect(component.isLoggedIn()).toBe(true);
		expect(component.isAdmin()).toBe(true);
	});

	it('should show notifications and the avatar when logged in', () => {
		expect(query('app-notification-menu')).toBeTruthy();
		expect(query('.user-btn-avatar')?.getAttribute('src')).toBe('test-url');
	});

	it('should show the user icon when the profile has no image', () => {
		mockUserService.profileSignal.set({});
		fixture.detectChanges();

		expect(query('.user-btn-avatar')).toBeNull();
		expect(query('.user-btn-icon')).toBeTruthy();
	});

	it('should hide notifications but reserve their space when logged out', () => {
		mockUserTokenService.hasValidAccessTokenSignal.set(false);
		fixture.detectChanges();

		expect(query('app-notification-menu')).toBeNull();
		expect(query('.notification-slot')).toBeTruthy();
		expect(query('.user-btn-icon')).toBeTruthy();
	});

	it('should ask to open the menu, and drop button and logo once it is open', () => {
		const opened = vi.fn().mockName('toggleMenu');
		component.toggleMenu.subscribe(opened);

		query<HTMLButtonElement>('[aria-label="Abrir menu"]')?.click();
		expect(opened).toHaveBeenCalledTimes(1);

		fixture.componentRef.setInput('hideLogo', true);
		fixture.detectChanges();
		expect(query('[aria-label="Abrir menu"]')).toBeNull();
		expect(query('.logo')).toBeNull();
	});
});
