import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HeaderStateService } from '@core/services/browser/header-state.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { DefaultOutletComponent } from './default-outlet.component';

describe('DefaultOutletComponent', () => {
	let component: DefaultOutletComponent;
	let fixture: ComponentFixture<DefaultOutletComponent>;

	const mockHeaderState = {
		isHiddenSignal: signal(false),
	};

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [DefaultOutletComponent, SharedTestingModule],
			providers: [
				{ provide: HeaderStateService, useValue: mockHeaderState },
			],
		}).compileComponents();

		fixture = TestBed.createComponent(DefaultOutletComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should open side nav', () => {
		component.openSideNav();
		expect(component.sidebarOpen()).toBe(true);
	});

	it('should keep the closed side nav out of the tab order', () => {
		const sidebar = fixture.nativeElement.querySelector('#side-menu');
		expect(sidebar.hasAttribute('inert')).toBe(true);

		component.openSideNav();
		fixture.detectChanges();
		expect(sidebar.hasAttribute('inert')).toBe(false);
	});

	it('should make the header solid only over scrolled content', () => {
		const header = () =>
			fixture.nativeElement.querySelector('app-header header');

		expect(header().classList).not.toContain('solid');

		component.isScrolled.set(true);
		fixture.detectChanges();
		expect(header().classList).toContain('solid');
	});

	it('should move the page along with the side nav only on large screens', () => {
		const content: HTMLElement =
			fixture.nativeElement.querySelector('.content-wrapper');
		const animate = vi
			.spyOn(content, 'animate')
			.mockReturnValue(undefined as never);

		component.isLargeScreen.set(false);
		component.openSideNav();
		fixture.detectChanges();
		component.closeSideNav();
		fixture.detectChanges();
		expect(animate).not.toHaveBeenCalled();

		component.isLargeScreen.set(true);
		component.openSideNav();
		fixture.detectChanges();
		expect(animate).toHaveBeenCalledTimes(1);
	});

	it('should leave the screen to a page that hides the header', () => {
		component.openSideNav();
		mockHeaderState.isHiddenSignal.set(true);
		fixture.detectChanges();

		const host: HTMLElement = fixture.nativeElement;
		expect(host.querySelector('app-header')).toBeNull();
		expect(host.querySelector('.sidebar-open')).toBeNull();
		expect(host.querySelector('#side-menu')?.hasAttribute('inert')).toBe(
			true,
		);

		mockHeaderState.isHiddenSignal.set(false);
		fixture.detectChanges();
		expect(host.querySelector('app-header')).toBeTruthy();
	});
});
