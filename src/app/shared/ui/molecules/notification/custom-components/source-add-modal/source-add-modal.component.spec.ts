import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SourceAddModalComponent } from './source-add-modal.component';

describe('SourceAddModalComponent', () => {
	let component: SourceAddModalComponent;
	let fixture: ComponentFixture<SourceAddModalComponent>;
	let close: jasmine.Spy;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [SourceAddModalComponent],
		}).compileComponents();

		close = jasmine.createSpy('close').and.resolveTo();
		fixture = TestBed.createComponent(SourceAddModalComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('existingUrls', ['https://a.com/x']);
		fixture.componentRef.setInput('close', close);
		fixture.detectChanges();
	});

	it('cannot be cancelled while saving, and can be used again if saving failed', async () => {
		let settle = () => {};
		close.and.returnValue(
			new Promise<void>((resolve) => {
				settle = resolve;
			}),
		);

		const saving = component.onSave();
		component.onCancel();
		expect(close).toHaveBeenCalledOnceWith({ urls: ['https://a.com/x'] });

		settle();
		await saving;
		component.onCancel();
		expect(close).toHaveBeenCalledWith(null);
	});
});
