import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MfaInputComponent } from './mfa-input.component';

describe('MfaInputComponent', () => {
	let fixture: ComponentFixture<MfaInputComponent>;
	let boxes: HTMLInputElement[];
	let code: string;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [provideZonelessChangeDetection()],
		});
		fixture = TestBed.createComponent(MfaInputComponent);
		document.body.appendChild(fixture.nativeElement);
		fixture.componentInstance.registerOnChange((value) => {
			code = value;
		});
		code = '';
		await fixture.whenStable();
		boxes = Array.from(fixture.nativeElement.querySelectorAll('input'));
	});

	afterEach(() => fixture.nativeElement.remove());

	async function type(index: number, value: string): Promise<void> {
		boxes[index].value = value;
		boxes[index].dispatchEvent(new Event('input'));
		await fixture.whenStable();
	}

	it('moves to the next box after a digit', async () => {
		await type(0, '4');

		expect(code).toBe('4');
		expect(document.activeElement).toBe(boxes[1]);
	});

	it('ignores what is not a digit', async () => {
		await type(0, 'a');

		expect(code).toBe('');
		expect(boxes[0].value).toBe('');
	});

	it('spreads a code filled in by the system over the boxes', async () => {
		expect(boxes[0].autocomplete).toBe('one-time-code');
		await type(0, '123456');

		expect(code).toBe('123456');
		expect(boxes.map((box) => box.value).join('')).toBe('123456');
	});

	it('accepts a code pasted with a space', async () => {
		const clipboardData = new DataTransfer();
		clipboardData.setData('text', '123 456');
		boxes[2].dispatchEvent(
			new ClipboardEvent('paste', { clipboardData, bubbles: true }),
		);
		await fixture.whenStable();

		expect(code).toBe('123456');
	});

	it('returns to the previous box on Backspace in an empty one', async () => {
		await type(0, '4');
		boxes[1].dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Backspace' }),
		);

		expect(document.activeElement).toBe(boxes[0]);
	});

	it('clears the boxes when the form is reset', async () => {
		await type(0, '123456');
		fixture.componentInstance.writeValue('');
		await fixture.whenStable();

		expect(boxes.every((box) => box.value === '')).toBeTrue();
	});
});
