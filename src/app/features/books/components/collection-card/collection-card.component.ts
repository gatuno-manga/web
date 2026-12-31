import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core';
import { RouterLink, UrlTree } from '@angular/router';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { collectionMeta } from './collection-meta';

const MOSAIC_MAX_COVERS = 4;

@Component({
	selector: 'app-collection-card',
	imports: [
		RouterLink,
		IconButtonComponent,
		IconsComponent,
		ImageFallbackDirective,
	],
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

	protected mosaic = computed(() =>
		this.covers().slice(0, MOSAIC_MAX_COVERS),
	);
	protected meta = computed(() =>
		collectionMeta(this.bookCount(), this.isPublic()),
	);

	protected onContextMenu(event: MouseEvent) {
		if (this.hasMenu()) this.openMenu.emit(event);
	}
}
