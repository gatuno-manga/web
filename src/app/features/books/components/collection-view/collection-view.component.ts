import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core';
import { BookGridComponent } from '@features/books/components/book-grid/book-grid.component';
import { bookCountLabel } from '@features/books/components/collection-card/book-count-label';
import { CollectionCoverComponent } from '@features/books/components/collection-cover/collection-cover.component';
import { BookList } from '@models/book.models';
import { CollectionSummary } from '@models/collection.models';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';

/** About two rows, so that a big collection does not start as a long empty page. */
const MAX_SKELETONS = 14;

/** An open collection. Takes the button of its menu as content, when it has one. */
@Component({
	selector: 'app-collection-view',
	imports: [
		BookGridComponent,
		BlurhashComponent,
		ButtonComponent,
		CollectionCoverComponent,
		IconButtonComponent,
	],
	templateUrl: './collection-view.component.html',
	styleUrl: './collection-view.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionViewComponent {
	/** Null while it loads. */
	collection = input.required<CollectionSummary | null>();
	/** Comes after the number of books. */
	detail = input<string | null>(null);
	books = input.required<BookList[]>();
	isLoadingBooks = input(false);
	hasBooksError = input(false);
	emptyText = input('Nenhum livro aqui ainda.');

	back = output<void>();
	retryBooks = output<void>();

	protected meta = computed(() => {
		const count = this.collection()?.bookIds.length ?? 0;
		return [bookCountLabel(count), this.detail()]
			.filter(Boolean)
			.join(' · ');
	});

	protected skeletonCount = computed(() =>
		Math.min(
			this.collection()?.bookIds.length ?? MAX_SKELETONS,
			MAX_SKELETONS,
		),
	);
}
