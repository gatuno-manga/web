import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core';
import {
	BookCardComponent,
	BookCardLayout,
} from '@features/books/components/book-card/book-card.component';
import { BookList } from '@models/book.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { readingPosition } from './reading-position';

@Component({
	selector: 'app-book-grid',
	standalone: true,
	imports: [BookCardComponent, IconsComponent],
	templateUrl: './book-grid.component.html',
	styleUrl: './book-grid.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [ChapterIndexPipe],
})
export class BookGridComponent {
	private readonly chapterIndexPipe = inject(ChapterIndexPipe);

	books = input.required<BookList[]>();
	isLoading = input<boolean>(false);
	type = input<BookCardLayout>('grid');
	skeletonCount = input<number>(14);
	/** Shows how far the reader is in each book, when the API tells it. */
	showProgress = input(false);
	emptyHint = input('Tente outra busca ou limpe os filtros.');

	protected readonly cards = computed(() =>
		this.books().map((book) => ({
			book,
			position: this.showProgress()
				? readingPosition(book, (index) =>
						this.chapterIndexPipe.transform(index),
					)
				: null,
		})),
	);

	skeletons = computed(() => new Array(this.skeletonCount()).fill(0));

	/** First row of a phone. The rest starts once the browser knows what is visible. */
	protected readonly eagerCount = 3;
}
