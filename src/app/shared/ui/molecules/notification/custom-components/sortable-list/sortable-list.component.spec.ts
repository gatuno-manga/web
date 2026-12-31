import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SortableListComponent } from './sortable-list.component';

@Component({
	imports: [SortableListComponent],
	template: `
		<app-sortable-list [(items)]="items" [itemName]="name">
			<ng-template let-item>{{ item }}</ng-template>
		</app-sortable-list>
	`,
})
class HostComponent {
	items = signal(['a', 'b', 'c']);
	name = (item: string) => item;
}

describe('SortableListComponent', () => {
	let fixture: ComponentFixture<HostComponent>;

	const button = (label: string) =>
		(fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
			`button[aria-label="${label}"]`,
		);
	const press = (key: string, label: string) => {
		button(label)?.dispatchEvent(new KeyboardEvent('keydown', { key }));
		fixture.detectChanges();
	};

	beforeEach(() => {
		fixture = TestBed.createComponent(HostComponent);
		document.body.appendChild(fixture.nativeElement);
		fixture.detectChanges();
	});

	afterEach(() => fixture.nativeElement.remove());

	it('changes the order without a mouse, and the focus follows the row', () => {
		press('ArrowDown', 'Mover a');

		expect(fixture.componentInstance.items()).toEqual(['b', 'a', 'c']);
		expect(document.activeElement).toBe(button('Mover a'));
	});

	it('stops at the ends of the list', () => {
		press('ArrowUp', 'Mover a');
		press('ArrowDown', 'Mover c');

		expect(fixture.componentInstance.items()).toEqual(['a', 'b', 'c']);
	});

	it('keeps the focus in the list when a row is removed, so it does not leave the dialog', () => {
		button('Remover c')?.click();
		fixture.detectChanges();

		expect(fixture.componentInstance.items()).toEqual(['a', 'b']);
		expect(document.activeElement).toBe(button('Mover b'));
	});
});
