import { A11yModule } from '@angular/cdk/a11y';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	ElementRef,
	Injector,
	inject,
	input,
	OnInit,
	output,
	signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BookService } from '@features/books/services/book.service';
import { DownloadService } from '@features/books/services/download.service';
import { Chapterlist } from '@models/book.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { firstValueFrom } from 'rxjs';

const PAGE_SIZE = 200;

type ChapterRow = Pick<Chapterlist, 'id' | 'title' | 'index'>;

@Component({
	selector: 'app-chapter-list',
	standalone: true,
	imports: [
		A11yModule,
		ChapterIndexPipe,
		IconButtonComponent,
		IconsComponent,
		RouterLink,
	],
	templateUrl: './chapter-list.component.html',
	styleUrl: './chapter-list.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(keydown.escape)': 'closed.emit()' },
})
export class ChapterListComponent implements OnInit {
	private bookService = inject(BookService);
	private downloadService = inject(DownloadService);
	private host = inject<ElementRef<HTMLElement>>(ElementRef);
	private injector = inject(Injector);
	private destroyRef = inject(DestroyRef);

	bookId = input.required<string>();
	bookTitle = input('');
	totalChapters = input(0);
	currentChapterId = input.required<string>();
	languageCode = input<string>();
	/** Where the reader is in the open chapter, such as "12 de 19". */
	position = input('');
	admin = input(false);
	hasOriginalLink = input(false);

	closed = output<void>();
	resetChapter = output<void>();
	openOriginalLink = output<void>();

	chapters = signal<ChapterRow[]>([]);
	state = signal<'loading' | 'ready' | 'offline' | 'error'>('loading');

	ngOnInit(): void {
		void this.load();
	}

	async load(): Promise<void> {
		this.state.set('loading');
		this.chapters.set([]);
		try {
			let cursor: string | undefined;
			do {
				const page = await firstValueFrom(
					this.bookService.getChapters(this.bookId(), {
						cursor,
						limit: PAGE_SIZE,
						languageCode: this.languageCode(),
					}),
				);
				if (this.destroyRef.destroyed) return;
				this.append(page.data);
				cursor = page.hasNextPage
					? (page.nextCursor ?? undefined)
					: undefined;
			} while (cursor);
			this.state.set('ready');
		} catch {
			await this.loadDownloaded();
		}
	}

	private async loadDownloaded(): Promise<void> {
		const downloaded = await this.downloadService
			.getChaptersByBook(this.bookId())
			.catch(() => []);
		this.chapters.set([]);
		this.append(
			downloaded
				.map(({ id, title, index }) => ({ id, title, index }))
				.sort((a, b) => a.index - b.index),
		);
		this.state.set(downloaded.length > 0 ? 'offline' : 'error');
	}

	private append(rows: ChapterRow[]): void {
		const isCurrent = (row: ChapterRow) =>
			row.id === this.currentChapterId();
		this.chapters.update((chapters) => [...chapters, ...rows]);
		if (!rows.some(isCurrent)) return;
		afterNextRender(
			() =>
				this.host.nativeElement
					.querySelector('[aria-current]')
					?.scrollIntoView({ block: 'center' }),
			{ injector: this.injector },
		);
	}
}
