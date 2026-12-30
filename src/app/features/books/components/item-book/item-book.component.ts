import { CommonModule, NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	output,
	signal,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { DownloadBadgeComponent } from '@features/books/components/download-badge/download-badge.component';
import { BookMenuService } from '@features/books/services/book-menu.service';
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
		DownloadBadgeComponent,
	],
	templateUrl: './item-book.component.html',
	styleUrl: './item-book.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [BookMenuService],
})
export class ItemBookComponent {
	book = input.required<BookList>();
	progress = input<{
		currentChapterTitle?: string;
		nextChapterTitle?: string;
		nextChapterId?: string;
		pageIndex?: number;
	}>();
	canRemove = input(false);
	remove = output<void>();

	private bookMenu = inject(BookMenuService);

	isImageLoaded = signal(false);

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
