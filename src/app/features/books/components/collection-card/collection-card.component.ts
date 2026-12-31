import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core';
import { RouterLink, UrlTree } from '@angular/router';
import { CollectionCoverComponent } from '@features/books/components/collection-cover/collection-cover.component';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { bookCountLabel } from './book-count-label';

@Component({
	selector: 'app-collection-card',
	imports: [RouterLink, IconButtonComponent, CollectionCoverComponent],
	templateUrl: './collection-card.component.html',
	styleUrl: './collection-card.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(contextmenu)': 'onContextMenu($event)' },
})
export class CollectionCardComponent {
	/** Not called `title`, which would also set the tooltip of the host. */
	name = input.required<string>();
	bookCount = input.required<number>();
	isPublic = input(false);

	/** Covers of the books, for a mosaic of up to four, or the cover chosen for the collection. */
	covers = input<string[]>([]);

	/** Where the card leads to. Without it the card is not a link. */
	link = input<string | UrlTree | null>(null);

	/** Shows the button that opens the menu, which the right click also opens. */
	hasMenu = input(false);
	openMenu = output<MouseEvent>();

	protected meta = computed(() => {
		const count = bookCountLabel(this.bookCount());
		return this.isPublic() ? `${count} · Pública` : count;
	});

	protected onContextMenu(event: MouseEvent) {
		if (this.hasMenu()) this.openMenu.emit(event);
	}
}
