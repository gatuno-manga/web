import { DatePipe, isPlatformBrowser, NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { BookService } from '@features/books/services/book.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from '@features/reading/services/reading-progress.service';
import { BookBasic, Chapter } from '@models/book.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { FlagPipe } from '@shared/utils/pipes/flag.pipe';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { ImageRevealDirective } from '@ui/directives/image-reveal.directive';
import { HalftoneComponent } from '@ui/molecules/halftone/halftone.component';
import { firstValueFrom } from 'rxjs';
import { dayLabel } from './day-label';

const HISTORY_SIZE = 100;
/** Books that fit on the first screen. */
const PRIORITY_COVERS = 3;

const flagPipe = new FlagPipe();
const UNKNOWN_FLAG = flagPipe.transform(null);

interface HistoryEntry {
	book: BookBasic;
	chapter: Chapter;
	readAt: Date;
	/** Fixed per book, as NgOptimizedImage does not accept changes to it. */
	coverPriority: boolean;
}

interface BookReads {
	book: BookBasic;
	flag: string | null;
	coverPriority: boolean;
	chapters: { id: string; label: string; readAt: Date }[];
}

@Component({
	selector: 'app-latest-reads',
	imports: [
		HalftoneComponent,
		ImageRevealDirective,
		DatePipe,
		IconButtonComponent,
		IconsComponent,
		ImageFallbackDirective,
		NgOptimizedImage,
		RouterLink,
	],
	providers: [ChapterIndexPipe],
	templateUrl: './latest-reads.component.html',
	styleUrl: './latest-reads.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LatestReadsComponent {
	private readonly bookService = inject(BookService);
	private readonly chapterService = inject(ChapterService);
	private readonly readingProgressService = inject(ReadingProgressService);
	private readonly sensitiveContentService = inject(SensitiveContentService);
	private readonly userTokenService = inject(UserTokenService);
	private readonly chapterIndexPipe = inject(ChapterIndexPipe);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	private readonly sensitiveToggle =
		viewChild.required<IconButtonComponent>('sensitiveToggle');

	/** Null until the history, which only the browser has, is read. */
	private readonly entries = signal<HistoryEntry[] | null>(null);
	private lastLoad = 0;

	protected readonly placeholders = [1, 2, 3, 4, 5];
	protected readonly showSensitiveContent = signal(false);
	protected readonly failed = signal(false);
	protected readonly loading = computed(
		() => !this.entries() && !this.failed(),
	);
	protected readonly empty = computed(() => this.entries()?.length === 0);

	private readonly visibleEntries = computed(() =>
		(this.entries() ?? []).filter(
			({ book }) =>
				this.showSensitiveContent() ||
				this.sensitiveContentService.isAllowed(book.sensitiveContent),
		),
	);
	protected readonly allHidden = computed(
		() => !!this.entries()?.length && this.visibleEntries().length === 0,
	);

	protected readonly days = computed(() => {
		const now = new Date();
		const days = new Map<string, Map<string, BookReads>>();

		for (const {
			book,
			chapter,
			readAt,
			coverPriority,
		} of this.visibleEntries()) {
			const label = dayLabel(readAt, now);
			const books = days.get(label) ?? new Map<string, BookReads>();
			days.set(label, books);

			const reads = books.get(book.id) ?? {
				book,
				flag: originFlag(book),
				coverPriority,
				chapters: [],
			};
			books.set(book.id, reads);
			reads.chapters.push({
				id: chapter.id,
				label: this.chapterLabel(chapter),
				readAt,
			});
		}

		return [...days].map(([label, books]) => ({
			label,
			books: [...books.values()],
		}));
	});

	constructor() {
		inject(MetaDataService).setMetaData({
			title: 'Histórico de Leitura',
			description: 'Veja os capítulos que você leu recentemente.',
		});

		effect(() => {
			this.userTokenService.userIdSignal();
			untracked(() => {
				this.showSensitiveContent.set(false);
				this.load();
			});
		});
	}

	protected toggleSensitiveContent() {
		this.showSensitiveContent.update((shown) => !shown);
	}

	/** The button that calls this goes away, so the focus moves to the toggle. */
	protected revealSensitiveContent() {
		this.showSensitiveContent.set(true);
		this.sensitiveToggle().focus();
	}

	protected async load() {
		if (!this.isBrowser) return;

		const load = ++this.lastLoad;
		this.entries.set(null);
		this.failed.set(false);
		try {
			const entries = await this.readHistory();
			if (load === this.lastLoad) this.entries.set(entries);
		} catch (error) {
			if (load !== this.lastLoad) return;
			console.error('Erro ao carregar histórico:', error);
			this.failed.set(true);
		}
	}

	private async readHistory(): Promise<HistoryEntry[]> {
		const progress = newestFirst(
			await this.readingProgressService.getAllProgress(
				this.userTokenService.userIdSignal() ?? undefined,
			),
		).slice(0, HISTORY_SIZE);
		if (progress.length === 0) return [];

		const bookIds = [...new Set(progress.map((p) => p.bookId))];
		const chapterIds = [...new Set(progress.map((p) => p.chapterId))];
		const [books, chapters] = await Promise.all([
			firstValueFrom(this.bookService.getBooksByIds(bookIds)),
			firstValueFrom(this.chapterService.getChaptersBatch(chapterIds)),
		]);
		const booksById = new Map(books.map((book) => [book.id, book]));
		const chaptersById = new Map(chapters.map((c) => [c.id, c]));
		const priorityIds = bookIds.slice(0, PRIORITY_COVERS);

		return progress.flatMap((p) => {
			const book = booksById.get(p.bookId);
			const chapter = chaptersById.get(p.chapterId);
			if (!book || !chapter) return [];
			return {
				book,
				chapter,
				readAt: new Date(p.updatedAt),
				coverPriority: priorityIds.includes(book.id),
			};
		});
	}

	private chapterLabel({ index, title }: Chapter): string {
		const number = this.chapterIndexPipe.transform(index);
		return title ? `Cap. ${number}: ${title}` : `Capítulo ${number}`;
	}
}

function newestFirst(progress: ReadingProgress[]): ReadingProgress[] {
	return [...progress].sort(
		(a, b) =>
			new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
	);
}

function originFlag(book: BookBasic): string | null {
	const flag = flagPipe.transform(book.originalLanguageCode);
	return flag === UNKNOWN_FLAG ? null : flag;
}
