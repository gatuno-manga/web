import { NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BookMenuService } from '@features/books/services/book-menu.service';
import { BookSummary } from '@models/book.models';
import { FlagPipe } from '@shared/utils/pipes/flag.pipe';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';

export type BookCardData = Pick<
	BookSummary,
	| 'id'
	| 'title'
	| 'cover'
	| 'description'
	| 'dominantColor'
	| 'originalLanguageCode'
>;

const flagPipe = new FlagPipe();
const UNKNOWN_FLAG = flagPipe.transform(null);
const regionNames = new Intl.DisplayNames(['pt-BR'], { type: 'region' });

@Component({
	selector: 'app-book-card',
	imports: [RouterLink, NgOptimizedImage, ImageFallbackDirective],
	templateUrl: './book-card.component.html',
	styleUrl: './book-card.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [BookMenuService],
	host: {
		'[style.--cover-color]': 'book().dominantColor || null',
		'(contextmenu)': 'bookMenu.open($event, book())',
	},
})
export class BookCardComponent {
	protected bookMenu = inject(BookMenuService);

	book = input.required<BookCardData>();
	/** Secondary line under the title. */
	meta = input<string | null>();
	/** Reading progress from 0 to 1; the bar is hidden without it. */
	progress = input<number | null>();

	/** Use `eager` for cards that are visible as soon as the page opens. */
	coverLoading = input<'lazy' | 'eager'>('lazy');

	hasProgress = computed(() => this.progress() != null);

	flag = computed(() => {
		const code = this.book().originalLanguageCode;
		const src = flagPipe.transform(code);
		if (!code || src === UNKNOWN_FLAG) return null;

		const region = code.trim().split('-')[1].toUpperCase();
		return { src, alt: `Origem: ${regionNames.of(region)}` };
	});
}
