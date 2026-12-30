import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import {
	BookCardComponent,
	BookCardLayout,
} from '@features/books/components/book-card/book-card.component';
import { BookList } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

@Component({
	selector: 'app-book-grid',
	standalone: true,
	imports: [BookCardComponent, IconsComponent],
	templateUrl: './book-grid.component.html',
	styleUrl: './book-grid.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookGridComponent {
	books = input.required<BookList[]>();
	isLoading = input<boolean>(false);
	type = input<BookCardLayout>('grid');
	skeletonCount = input<number>(14);
	emptyHint = input('Tente outra busca ou limpe os filtros.');

	skeletons = computed(() => new Array(this.skeletonCount()).fill(0));

	/** First row of a phone. The rest starts once the browser knows what is visible. */
	protected readonly eagerCount = 3;
}
