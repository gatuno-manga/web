import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { CollectionEditModalComponent } from './collection-edit-modal.component';

describe('CollectionEditModalComponent', () => {
	function render(close: Mock) {
		const fixture = TestBed.createComponent(CollectionEditModalComponent);
		fixture.componentRef.setInput('initialData', {
			title: 'Romance',
			description: '',
			isPublic: false,
		});
		fixture.componentRef.setInput('close', close);
		fixture.detectChanges();
		return fixture;
	}

	it('sends a change once and shows why it failed, with the text kept', async () => {
		let answer: (message: string | null) => void = () => {};
		const close = vi
			.fn()
			.mockName('close')
			.mockReturnValue(
				new Promise<string | null>((resolve) => {
					answer = resolve;
				}),
			);
		const fixture = render(close);
		const dialog = fixture.componentInstance;

		dialog.title.set('  Drama ');
		const saved = dialog.save();
		dialog.save();
		expect(close).toHaveBeenCalledTimes(1);
		expect(close).toHaveBeenCalledWith({
			title: 'Drama',
			description: '',
			isPublic: false,
		});

		answer('Não deu.');
		await saved;
		fixture.detectChanges();

		expect(
			fixture.nativeElement.querySelector('[role="alert"]').textContent,
		).toBe('Não deu.');
		expect(dialog.title()).toBe('  Drama ');
		expect(dialog.pending()).toBe(false);
	});

	it('does not save a collection without a name', () => {
		const close = vi.fn().mockName('close');
		const fixture = render(close);

		fixture.componentInstance.title.set('   ');
		fixture.componentInstance.save();

		expect(close).not.toHaveBeenCalled();
	});
});
