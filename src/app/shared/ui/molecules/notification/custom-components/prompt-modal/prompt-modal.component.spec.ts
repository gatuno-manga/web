import { provideHttpClient, withXhr } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { Mock } from 'vitest';
import { PromptModalComponent } from './prompt-modal.component';

describe('PromptModalComponent', () => {
	let component: PromptModalComponent;
	let fixture: ComponentFixture<PromptModalComponent>;
	let closeSpy: Mock;

	beforeEach(async () => {
		closeSpy = vi.fn().mockName('close');

		await TestBed.configureTestingModule({
			imports: [PromptModalComponent],
			providers: [provideHttpClient(withXhr())],
		}).compileComponents();

		fixture = TestBed.createComponent(PromptModalComponent);
		component = fixture.componentInstance;

		// Set required input
		fixture.componentRef.setInput('close', closeSpy);

		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should display title and message', () => {
		fixture.componentRef.setInput('title', 'Test Title');
		fixture.componentRef.setInput('message', 'Test Message');
		fixture.detectChanges();

		const titleEl = fixture.debugElement.query(
			By.css('.prompt-header h2'),
		).nativeElement;
		const messageEl = fixture.debugElement.query(
			By.css('.prompt-header p'),
		).nativeElement;

		expect(titleEl.textContent).toContain('Test Title');
		expect(messageEl.textContent).toContain('Test Message');
	});

	it('should start with the value it receives', async () => {
		fixture.componentRef.setInput('value', 'Nota atual');
		fixture.detectChanges();
		await fixture.whenStable();

		const textArea = fixture.debugElement.query(By.css('app-text-area'));
		expect(textArea.componentInstance.value()).toBe('Nota atual');
	});

	it('should keep the text and show the reason when saving fails', async () => {
		closeSpy.mockResolvedValue('Não foi possível salvar.');
		component.inputValue.set('Minha nota');

		await component.confirm();
		fixture.detectChanges();

		const alert = fixture.nativeElement.querySelector('[role="alert"]');
		expect(alert.textContent).toContain('Não foi possível salvar.');
		expect(component.inputValue()).toBe('Minha nota');
		expect(component.pending()).toBe(false);
	});

	it('should not save twice while the first save is pending', () => {
		closeSpy.mockReturnValue(new Promise(() => {}));

		component.confirm();
		component.confirm();

		expect(closeSpy).toHaveBeenCalledTimes(1);
	});

	it('should cancel on Escape', () => {
		fixture.nativeElement
			.querySelector('textarea')
			.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
			);

		expect(closeSpy).toHaveBeenCalledTimes(1);

		expect(closeSpy).toHaveBeenCalledWith(null);
	});

	it('should call close with null on cancel', () => {
		const cancelBtn = fixture.debugElement.queryAll(
			By.css('app-button'),
		)[0]; // First button is cancel
		cancelBtn.triggerEventHandler('click', null);

		expect(closeSpy).toHaveBeenCalledWith(null);
	});

	it('should call close with value on confirm', () => {
		component.inputValue.set('Confirmed Value');
		const confirmBtn = fixture.debugElement.queryAll(
			By.css('app-button'),
		)[1]; // Second button is confirm
		confirmBtn.triggerEventHandler('click', null);

		expect(closeSpy).toHaveBeenCalledWith('Confirmed Value');
	});

	it('should focus textarea after view init', async () => {
		vi.useFakeTimers();
		const textAreaComponent = component.textArea() as any;

		if (textAreaComponent?.textareaRef) {
			const focusSpy = vi.fn().mockName('focus');
			const mockNativeElement = { focus: focusSpy };

			// Mock the signal textareaRef()
			(textAreaComponent as any).textareaRef = signal({
				nativeElement: mockNativeElement,
			});

			component.ngAfterViewInit();
			await vi.advanceTimersByTimeAsync(100);
			expect(focusSpy).toHaveBeenCalled();
		} else {
			component.ngAfterViewInit();
			await vi.advanceTimersByTimeAsync(100);
		}
	});
});
