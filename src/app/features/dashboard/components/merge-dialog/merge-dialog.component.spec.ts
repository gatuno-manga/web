import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import type { Mock } from 'vitest';
import { MergeDialogComponent } from './merge-dialog.component';

describe('MergeDialogComponent', () => {
	let fixture: ComponentFixture<MergeDialogComponent>;
	let merge: Mock;
	let close: Mock;

	const root = () => fixture.nativeElement as HTMLElement;
	const find = <T extends HTMLElement>(selector: string, text = ''): T => {
		const element = Array.from(root().querySelectorAll<T>(selector)).find(
			(item) => !text || item.textContent?.trim() === text,
		);
		if (!element) throw new Error(`no ${selector} "${text}"`);
		return element;
	};
	const confirmButton = () => find<HTMLButtonElement>('.action--danger');
	const options = () => Array.from(root().querySelectorAll('.option'));
	const check = (name: string) => {
		find('.option', name).click();
		fixture.detectChanges();
	};
	const search = (text: string) => {
		const input = find<HTMLInputElement>('[type=search]');
		input.value = text;
		input.dispatchEvent(new Event('input'));
		fixture.detectChanges();
	};

	beforeEach(() => {
		merge = vi.fn().mockName('merge').mockReturnValue(of(null));
		close = vi.fn().mockName('close');
		fixture = TestBed.createComponent(MergeDialogComponent);
		fixture.componentRef.setInput('target', { id: 't1', name: 'Ação' });
		fixture.componentRef.setInput('items', [
			{ id: 't2', name: 'Action' },
			{ id: 't3', name: 'Ação e luta' },
		]);
		fixture.componentRef.setInput('singular', 'tag');
		fixture.componentRef.setInput('plural', 'tags');
		fixture.componentRef.setInput('merge', merge);
		fixture.componentRef.setInput('close', close);
		fixture.detectChanges();
	});

	it('says how many tags stop existing, as it cannot be undone', () => {
		expect(confirmButton().disabled).toBe(true);

		check('Action');
		expect(confirmButton().textContent?.trim()).toBe('Mesclar 1 tag');

		check('Ação e luta');
		expect(confirmButton().textContent?.trim()).toBe('Mesclar 2 tags');
	});

	it('keeps what was checked when the search hides it', () => {
		check('Action');
		search('acao');
		expect(options().map((option) => option.textContent?.trim())).toEqual([
			'Ação e luta',
		]);

		confirmButton().click();

		expect(merge).toHaveBeenCalledTimes(1);

		expect(merge).toHaveBeenCalledWith(['t2']);
		expect(close).toHaveBeenCalled();
	});

	it('sends one request and stays open until it ends', () => {
		const response = new Subject<void>();
		merge.mockReturnValue(response);
		check('Action');

		fixture.componentInstance.confirm();
		fixture.componentInstance.confirm();
		fixture.componentInstance.cancel();

		expect(merge).toHaveBeenCalledTimes(1);
		expect(close).not.toHaveBeenCalled();
	});

	it('keeps the choice when the merge fails, to try again', () => {
		merge.mockReturnValue(throwError(() => new Error('offline')));
		check('Action');

		confirmButton().click();
		fixture.detectChanges();

		expect(close).not.toHaveBeenCalled();
		expect(root().textContent).toContain('Não foi possível mesclar');
		expect(confirmButton().textContent?.trim()).toBe('Mesclar 1 tag');
	});
});
