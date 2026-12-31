import { DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	contentChild,
	ElementRef,
	Injector,
	inject,
	input,
	model,
	TemplateRef,
	viewChildren,
} from '@angular/core';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

/**
 * Rows that can be removed and put in order, by dragging or with the arrow
 * keys. The projected template draws what goes between the two controls.
 */
@Component({
	selector: 'app-sortable-list',
	imports: [
		DragDropModule,
		NgTemplateOutlet,
		IconsComponent,
		IconButtonComponent,
	],
	templateUrl: './sortable-list.component.html',
	styleUrl: './sortable-list.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[class.lined]': 'lined()' },
})
export class SortableListComponent<T> {
	private injector = inject(Injector);

	items = model.required<T[]>();
	itemName = input.required<(item: T, index: number) => string>();
	lined = input(true);

	protected row =
		contentChild.required<TemplateRef<{ $implicit: T; index: number }>>(
			TemplateRef,
		);
	private handles = viewChildren<ElementRef<HTMLButtonElement>>('handle');

	protected move(from: number, to: number): void {
		const items = [...this.items()];
		moveItemInArray(items, from, to);
		this.items.set(items);
	}

	protected moveWithKeyboard(event: Event, from: number, step: 1 | -1): void {
		event.preventDefault();
		const to = from + step;
		if (to < 0 || to >= this.items().length) return;
		this.move(from, to);
		this.focusRow(to);
	}

	protected remove(index: number): void {
		this.items.update((items) => items.filter((_, i) => i !== index));
		this.focusRow(Math.min(index, this.items().length - 1));
	}

	/** The row under focus moved or left, which drops the focus out of the dialog. */
	private focusRow(index: number): void {
		afterNextRender(() => this.handles()[index]?.nativeElement.focus(), {
			injector: this.injector,
		});
	}
}
