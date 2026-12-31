import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { ReaderSettingsPanelComponent } from './reader-settings-panel.component';

describe('ReaderSettingsPanelComponent', () => {
	let fixture: ComponentFixture<ReaderSettingsPanelComponent>;
	let closed: Mock;

	beforeEach(() => {
		TestBed.configureTestingModule({
			imports: [ReaderSettingsPanelComponent],
			providers: [provideHttpClient()],
		});
		fixture = TestBed.createComponent(ReaderSettingsPanelComponent);
		closed = vi.fn().mockName('closed');
		fixture.componentInstance.closed.subscribe(closed);
		fixture.detectChanges();
	});

	const escapeOn = (selector: string) =>
		fixture.nativeElement
			.querySelector(selector)
			.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
			);

	it('should close with the button and with Escape', () => {
		fixture.nativeElement
			.querySelector('[aria-label="Fechar ajustes"]')
			.click();
		escapeOn('.dialog');
		expect(closed).toHaveBeenCalledTimes(2);
	});

	it('should let the first Escape close an open select instead of the panel', () => {
		fixture.nativeElement.querySelector('[role="combobox"]').click();
		fixture.detectChanges();
		escapeOn('[role="combobox"]');
		expect(closed).not.toHaveBeenCalled();
	});
});
