import { IMAGE_LOADER, ImageLoader, NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	OnInit,
	viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TravellingCoverService } from '@core/services/browser/travelling-cover.service';
import { DownloadBadgeComponent } from '@features/books/components/download-badge/download-badge.component';
import { BookMenuService } from '@features/books/services/book-menu.service';
import { BookList, BookSummary } from '@models/book.models';
import { coverForWidth } from '@shared/utils/cover-size';
import { FlagPipe } from '@shared/utils/pipes/flag.pipe';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { ImageRevealDirective } from '@ui/directives/image-reveal.directive';
import { HalftoneComponent } from '@ui/molecules/halftone/halftone.component';

export type BookCardData = Pick<
	BookSummary,
	| 'id'
	| 'title'
	| 'cover'
	| 'description'
	| 'blurHash'
	| 'dominantColor'
	| 'originalLanguageCode'
> &
	Pick<BookList, 'coverVariants'>;

export type BookCardLayout = 'grid' | 'list' | 'cover';

/** More than any layout shows, so that long texts do not weigh on the page. */
const SYNOPSIS_MAX_LENGTH = 320;

const flagPipe = new FlagPipe();
const UNKNOWN_FLAG = flagPipe.transform(null);
const regionNames = new Intl.DisplayNames(['pt-BR'], { type: 'region' });

@Component({
	selector: 'app-book-card',
	imports: [
		RouterLink,
		NgOptimizedImage,
		ImageFallbackDirective,
		ImageRevealDirective,
		HalftoneComponent,
		DownloadBadgeComponent,
	],
	templateUrl: './book-card.component.html',
	styleUrl: './book-card.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [BookMenuService],
	viewProviders: [
		{
			provide: IMAGE_LOADER,
			useFactory: (): ImageLoader => {
				const card = inject(BookCardComponent);
				return ({ src, width }) =>
					width
						? coverForWidth(src, card.book().coverVariants, width)
						: src;
			},
		},
	],
	host: {
		'[class]': '"layout-" + layout()',
		'[class.has-cover-color]': '!!book().dominantColor',
		'[style.--cover-color]': 'book().dominantColor || null',
		'(contextmenu)': 'bookMenu.open($event, book())',
	},
})
export class BookCardComponent implements OnInit {
	protected bookMenu = inject(BookMenuService);
	protected travellingCover = inject(TravellingCoverService);

	book = input.required<BookCardData>();
	layout = input<BookCardLayout>('grid');
	/** Secondary line under the title. */
	meta = input<string | null>();
	/** Reading progress from 0 to 1, for the grid layout; the bar is hidden without it. */
	progress = input<number | null>();

	/** Shows whether the book is downloaded, or how far its download is. */
	downloadStatus = input(false);

	/**
	 * Use `eager` for cards that are visible as soon as the page opens, and
	 * `priority` for the main one of them. Only the initial value counts.
	 */
	coverLoading = input<'lazy' | 'eager' | 'priority'>('lazy');
	/** A card may move in the list, but NgOptimizedImage forbids later changes. */
	protected loading: 'lazy' | 'eager' | 'priority' = 'lazy';

	protected reveal = viewChild(ImageRevealDirective);

	hasProgress = computed(() => this.progress() != null);

	synopsis = computed(() =>
		this.book().description?.slice(0, SYNOPSIS_MAX_LENGTH),
	);

	/** Covers of downloaded books are object or data URLs, which NgOptimizedImage rejects. */
	offlineCover = computed(() => {
		const cover = this.book().cover;
		return cover && /^(blob|data):/.test(cover) ? cover : null;
	});

	flag = computed(() => {
		const code = this.book().originalLanguageCode;
		const src = flagPipe.transform(code);
		if (!code || src === UNKNOWN_FLAG) return null;

		const region = code.trim().split('-')[1].toUpperCase();
		return { src, alt: `Origem: ${regionNames.of(region)}` };
	});

	ngOnInit() {
		this.loading = this.coverLoading();
	}
}
