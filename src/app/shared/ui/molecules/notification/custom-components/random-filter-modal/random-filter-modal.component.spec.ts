import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	RandomFilterModalComponent,
	RandomFilterResult,
} from './random-filter-modal.component';

describe('RandomFilterModalComponent', () => {
	let component: RandomFilterModalComponent;
	let fixture: ComponentFixture<RandomFilterModalComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [RandomFilterModalComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(RandomFilterModalComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should initialize with default values', () => {
		expect(component.randomizeTags()).toBe(true);
		expect(component.randomizeTypes()).toBe(true);
		expect(component.randomizeSensitive()).toBe(false);
	});

	it('should toggle randomizeTags signal', () => {
		component.randomizeTags.set(false);
		expect(component.randomizeTags()).toBe(false);

		component.randomizeTags.set(true);
		expect(component.randomizeTags()).toBe(true);
	});

	it('should toggle randomizeTypes signal', () => {
		component.randomizeTypes.set(true);
		expect(component.randomizeTypes()).toBe(true);

		component.randomizeTypes.set(false);
		expect(component.randomizeTypes()).toBe(false);
	});

	it('should toggle randomizeSensitive signal', () => {
		component.randomizeSensitive.set(true);
		expect(component.randomizeSensitive()).toBe(true);

		component.randomizeSensitive.set(false);
		expect(component.randomizeSensitive()).toBe(false);
	});

	it('should call close with result on confirm', () => {
		const closeSpy = vi.fn().mockName('close');
		fixture.componentRef.setInput('close', closeSpy);

		component.randomizeTags.set(true);
		component.randomizeTypes.set(false);
		component.randomizeSensitive.set(true);

		component.confirm();

		expect(closeSpy).toHaveBeenCalledWith({
			tags: true,
			types: false,
			sensitive: true,
		} as RandomFilterResult);
	});

	it('should call close with null on cancel', () => {
		const closeSpy = vi.fn().mockName('close');
		fixture.componentRef.setInput('close', closeSpy);

		component.cancel();

		expect(closeSpy).toHaveBeenCalledWith(null);
	});

	it('should not throw if close is not defined on confirm', () => {
		fixture.componentRef.setInput('close', undefined as any);

		expect(() => component.confirm()).not.toThrow();
	});

	it('should not throw if close is not defined on cancel', () => {
		fixture.componentRef.setInput('close', undefined as any);

		expect(() => component.cancel()).not.toThrow();
	});
});
