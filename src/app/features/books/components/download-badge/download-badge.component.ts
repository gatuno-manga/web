import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	signal,
} from '@angular/core';
import { DownloadProgress } from '@core/models/offline.models';
import { BookMenuService } from '@features/books/services/book-menu.service';
import { DownloadService } from '@features/books/services/download.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

/** Download state of a book. The card around it must provide BookMenuService. */
@Component({
	selector: 'app-download-badge',
	imports: [IconsComponent],
	templateUrl: './download-badge.component.html',
	styleUrl: './download-badge.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DownloadBadgeComponent {
	private downloadService = inject(DownloadService);
	protected menu = inject(BookMenuService);

	bookId = input.required<string>();

	private chapters = signal<DownloadProgress[]>([]);

	isDownloading = computed(
		() =>
			this.menu.isDownloadingBook() ||
			this.chapters().some(
				(chapter) =>
					chapter.status === 'downloading' ||
					chapter.status === 'pending',
			),
	);

	percent = computed(() => {
		const chapters = this.chapters();
		if (!this.menu.isDownloadingBook()) return ratio(chapters);

		const total = this.menu.downloadingTotalChapters();
		if (total === 0) return 0;
		const active = chapters.filter(
			(chapter) => chapter.status === 'downloading',
		);
		return Math.round(
			(this.menu.downloadingCurrentChapter() * 100 +
				ratio(active.slice(0, 1))) /
				total,
		);
	});

	constructor() {
		effect(() => {
			this.downloadService
				.isBookDownloaded(this.bookId())
				.then((downloaded) => this.menu.isDownloaded.set(downloaded));
		});

		effect((onCleanup) => {
			const subscription = this.downloadService
				.getBookDownloadProgress(this.bookId())
				.subscribe((chapters) => this.chapters.set(chapters));
			onCleanup(() => subscription.unsubscribe());
		});
	}
}

function ratio(chapters: DownloadProgress[]): number {
	const sum = (key: 'current' | 'total') =>
		chapters.reduce((acc, chapter) => acc + (chapter[key] || 0), 0);
	const total = sum('total');
	return total > 0 ? Math.round((sum('current') / total) * 100) : 0;
}
