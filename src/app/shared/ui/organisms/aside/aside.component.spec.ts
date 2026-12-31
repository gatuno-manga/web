import { PLATFORM_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AsideComponent } from './aside.component';

describe('AsideComponent', () => {
	let component: AsideComponent;
	let fixture: ComponentFixture<AsideComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [
				AsideComponent,
				(await import('@angular/common/http/testing'))
					.HttpClientTestingModule,
			],
			providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
		}).compileComponents();

		fixture = TestBed.createComponent(AsideComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('toggle/open/close should change isOpen', () => {
		component.isOpen.set(false);
		component.toggle();
		expect(component.isOpen()).toBe(true);
		component.close();
		expect(component.isOpen()).toBe(false);
		component.open();
		expect(component.isOpen()).toBe(true);
	});

	it('getDragTransform returns correct values for closed/open and direction', () => {
		fixture.componentRef.setInput('position', 'right');
		(component as any).isDragging.set(false);
		component.isOpen.set(false);
		expect(component.dragTransform()).toBe('translateX(100%)');

		component.isOpen.set(true);
		expect(component.dragTransform()).toBe('translateX(0)');
	});

	it('handleKeyboardEvent with ctrl/meta + b toggles', () => {
		component.isOpen.set(false);
		const ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true });
		component.handleKeyboardEvent(ev as KeyboardEvent);
		expect(component.isOpen()).toBe(true);
	});

	// With a transition, the open panel would trail behind the finger.
	it('should follow the finger without a transition while it is dragged', () => {
		component.open();
		fixture.detectChanges();
		const content = fixture.nativeElement.querySelector('.aside-content');
		const touch = (type: string, clientX: number) => {
			const point = new Touch({
				identifier: 1,
				target: document.body,
				clientX,
			});
			document.dispatchEvent(
				new TouchEvent(type, {
					touches: type === 'touchend' ? [] : [point],
					changedTouches: [point],
				}),
			);
			fixture.detectChanges();
		};

		touch('touchstart', 100);
		touch('touchmove', 140);
		expect(content.style.transform).toBe('translateX(40px)');
		expect(getComputedStyle(content).transitionProperty).toBe('none');

		touch('touchend', 140);
		expect(getComputedStyle(content).transitionProperty).not.toBe('none');
	});
});
