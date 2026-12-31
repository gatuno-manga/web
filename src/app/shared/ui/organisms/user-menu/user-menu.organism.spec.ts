import { BreakpointObserver } from '@angular/cdk/layout';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { UserService } from '@features/user/services/user.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of } from 'rxjs';
import { UserMenuOrganismComponent } from './user-menu.organism';

describe('UserMenuOrganismComponent', () => {
	let fixture: ComponentFixture<UserMenuOrganismComponent>;
	const loggedIn = signal(false);

	const query = <T extends HTMLElement>(selector: string) =>
		(fixture.nativeElement as HTMLElement).querySelector<T>(selector);
	const trigger = () => query<HTMLButtonElement>('.user-btn');
	const toggle = () => {
		trigger()?.click();
		fixture.detectChanges();
	};

	beforeEach(async () => {
		loggedIn.set(false);

		await TestBed.configureTestingModule({
			imports: [UserMenuOrganismComponent, SharedTestingModule],
			providers: [
				{
					provide: UserTokenService,
					useValue: { hasValidAccessTokenSignal: loggedIn },
				},
				{
					provide: UserService,
					useValue: {
						profileSignal: signal({ id: 'u1', name: 'Luna' }),
					},
				},
				{
					provide: SensitiveContentService,
					useValue: {
						allowContentSignal: signal([]),
						getSensitiveContent: () => of([]),
					},
				},
				{
					provide: BreakpointObserver,
					useValue: { observe: () => of({ matches: true }) },
				},
			],
		}).compileComponents();

		fixture = TestBed.createComponent(UserMenuOrganismComponent);
		fixture.detectChanges();
	});

	it('should open and close with the button', () => {
		expect(trigger()?.getAttribute('aria-expanded')).toBe('false');

		toggle();
		expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
		expect(query('#user-menu')).toBeTruthy();

		toggle();
		expect(query('#user-menu')).toBeNull();
	});

	it('should offer login when logged out and logout when logged in', () => {
		toggle();
		expect(query('.login-link')).toBeTruthy();
		expect(query('.logout-btn')).toBeNull();

		loggedIn.set(true);
		fixture.detectChanges();
		expect(query('.login-link')).toBeNull();
		expect(query('.logout-btn')).toBeTruthy();
	});

	it('should link to the public profile of who is logged in', () => {
		loggedIn.set(true);
		toggle();

		expect(query('a[href="/users/u1"]')?.textContent).toContain('Luna');
	});

	it('should keep the focus in the menu when a list replaces the other', () => {
		document.body.appendChild(fixture.nativeElement);
		toggle();

		query('[data-view=theme]')?.click();
		fixture.detectChanges();
		expect(document.activeElement?.getAttribute('aria-label')).toBe(
			'Tema, voltar',
		);
		expect(query('[aria-pressed=true]')).toBeTruthy();

		(document.activeElement as HTMLElement).click();
		fixture.detectChanges();
		expect(document.activeElement).toBe(query('[data-view=theme]'));
	});

	it('should close with Escape and return focus to the button', () => {
		document.body.appendChild(fixture.nativeElement);
		toggle();

		query('#user-menu')?.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
		);
		fixture.detectChanges();

		expect(query('#user-menu')).toBeNull();
		expect(document.activeElement).toBe(trigger());
	});

	it('should close when another part of the page is clicked', () => {
		toggle();
		document.body.click();

		expect(fixture.componentInstance.isOpen()).toBeFalse();
	});
});
