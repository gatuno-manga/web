import { CommonModule, NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	output,
	signal,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { BookMenuService } from '@features/books/services/book-menu.service';
import { DownloadService } from '@features/books/services/download.service';
import { BookList } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';

@Component({
	selector: 'app-item-book',
	standalone: true,
	imports: [
		RouterModule,
		NgOptimizedImage,
		BlurhashComponent,
		CommonModule,
		IconsComponent,
		ImageFallbackDirective,
	],
	templateUrl: './item-book.component.html',
	styleUrl: './item-book.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [BookMenuService],
})
export class ItemBookComponent {
	book = input.required<BookList>();
	type = input<'grid' | 'list' | 'cover'>('grid');
	priority = input(false);
	progress = input<{
		currentChapterTitle?: string;
		nextChapterTitle?: string;
		nextChapterId?: string;
		pageIndex?: number;
	}>();
	canRemove = input(false);
	remove = output<void>();

	private downloadService = inject(DownloadService);
	private bookMenu = inject(BookMenuService);

	isImageLoaded = signal(false);
	isDownloaded = this.bookMenu.isDownloaded;

	// Fetch dynamic progress updates from DownloadService
	downloadProgress = signal<
		import('@core/models/offline.models').DownloadProgress[]
	>([]);
	isDownloadingBook = this.bookMenu.isDownloadingBook;
	downloadingTotalChapters = this.bookMenu.downloadingTotalChapters;
	downloadingCurrentChapter = this.bookMenu.downloadingCurrentChapter;

	isDownloading = computed(() => {
		const progresses = this.downloadProgress() || [];
		const isProgressing = progresses.some(
			(p) => p.status === 'downloading' || p.status === 'pending',
		);
		return this.isDownloadingBook() || isProgressing;
	});

	downloadPercent = computed(() => {
		const progresses = this.downloadProgress() || [];

		if (this.isDownloadingBook()) {
			const totalChapters = this.downloadingTotalChapters();
			if (totalChapters === 0) return 0;

			const currentChapIdx = this.downloadingCurrentChapter();
			const activeProgress = progresses.find(
				(p) => p.status === 'downloading',
			);
			let currentChapPercent = 0;
			if (activeProgress && activeProgress.total > 0) {
				currentChapPercent =
					activeProgress.current / activeProgress.total;
			}

			return (
				((currentChapIdx + currentChapPercent) / totalChapters) * 100
			);
		}

		if (progresses.length === 0) return 0;
		const total = progresses.reduce(
			(acc, curr) => acc + (curr.total || 0),
			0,
		);
		const current = progresses.reduce(
			(acc, curr) => acc + (curr.current || 0),
			0,
		);
		return total > 0 ? (current / total) * 100 : 0;
	});

	dashOffset = computed(() => {
		// Circular progress ring length is ~70
		const percent = this.downloadPercent();
		return 70 - (70 * percent) / 100;
	});

	constructor() {
		effect(() => {
			const bookId = this.book()?.id;
			if (bookId) {
				this.downloadService
					.isBookDownloaded(bookId)
					.then((downloaded) => this.isDownloaded.set(downloaded));
			}
		});

		effect((onCleanup) => {
			const bookId = this.book()?.id;
			if (bookId) {
				const sub = this.downloadService
					.getBookDownloadProgress(bookId)
					.subscribe((progresses) => {
						this.downloadProgress.set(progresses);
					});
				onCleanup(() => sub.unsubscribe());
			}
		});
	}

	onRemove(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		this.remove.emit();
	}

	cardCoverStyle = computed(() => {
		if (
			this.book().cover &&
			!(this.book().blurHash || this.book().coverMetadata?.blurHash)
		) {
			return { '--card-cover': `url(${this.book().cover})` };
		}
		return {};
	});

	truncatedDescription = computed(() => {
		const desc = this.book()?.description?.toString() || '';
		if (desc.length > 150) {
			return `${desc.substring(0, 150)}...`;
		}
		return desc;
	});

	truncatedTitle = computed(() => {
		const title = this.book()?.title?.toString() || '';
		if (title.length > 80) {
			return `${title.substring(0, 80)}...`;
		}
		return title;
	});

	onImageLoad() {
		this.isImageLoaded.set(true);
	}

	isBlobUrl(url: string | undefined | null): boolean {
		return typeof url === 'string' && url.startsWith('blob:');
	}

	onContextMenu(event: MouseEvent) {
		this.bookMenu.open(event, this.book());
	}
}
