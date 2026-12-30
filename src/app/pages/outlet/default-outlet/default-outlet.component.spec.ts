import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HeaderStateService } from '@core/services/browser/header-state.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { DefaultOutletComponent } from './default-outlet.component';

describe('DefaultOutletComponent', () => {
	let component: DefaultOutletComponent;
	let fixture: ComponentFixture<DefaultOutletComponent>;

	const mockHeaderState = {
		isFixedSignal: signal(false),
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
		expect(component.sidebarOpen()).toBeTrue();
	});

	it('should keep the closed side nav out of the tab order', () => {
		const sidebar = fixture.nativeElement.querySelector('#side-menu');
		expect(sidebar.hasAttribute('inert')).toBeTrue();

		component.openSideNav();
		fixture.detectChanges();
		expect(sidebar.hasAttribute('inert')).toBeFalse();
	});

	it('should make the header solid only when sticky over scrolled content', () => {
		const header = () =>
			fixture.nativeElement.querySelector('app-header header');

		expect(header().classList).not.toContain('solid');

		component.isScrolled.set(true);
		fixture.detectChanges();
		expect(header().classList).toContain('solid');

		mockHeaderState.isFixedSignal.set(true);
		fixture.detectChanges();
		expect(header().classList).not.toContain('solid');
		mockHeaderState.isFixedSignal.set(false);
	});
});
