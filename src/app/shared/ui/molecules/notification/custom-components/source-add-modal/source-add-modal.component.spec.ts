import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { SourceAddModalComponent } from './source-add-modal.component';

describe('SourceAddModalComponent', () => {
	let component: SourceAddModalComponent;
	let fixture: ComponentFixture<SourceAddModalComponent>;
	let close: Mock;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [SourceAddModalComponent],
		}).compileComponents();

		close = vi.fn().mockName('close').mockResolvedValue(undefined);
		fixture = TestBed.createComponent(SourceAddModalComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('existingUrls', ['https://a.com/x']);
		fixture.componentRef.setInput('close', close);
		fixture.detectChanges();
	});

	it('cannot be cancelled while saving, and can be used again if saving failed', async () => {
		let settle = () => {};
		close.mockReturnValue(
			new Promise<void>((resolve) => {
				settle = resolve;
			}),
		);

		const saving = component.onSave();
		component.onCancel();
		expect(close).toHaveBeenCalledTimes(1);
		expect(close).toHaveBeenCalledWith({ urls: ['https://a.com/x'] });

		settle();
		await saving;
		component.onCancel();
		expect(close).toHaveBeenCalledWith(null);
	});
});
