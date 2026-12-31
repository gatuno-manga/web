import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	Injector,
	inject,
	makeStateKey,
	PendingTasks,
	PLATFORM_ID,
	signal,
	TransferState,
	untracked,
} from '@angular/core';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { BookCardComponent } from '@features/books/components/book-card/book-card.component';
import { BookService } from '@features/books/services/book.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import {
	ReadingProgress,
	ReadingProgressService,
} from '@features/reading/services/reading-progress.service';
import {
	BookSummary,
	Chapter,
	HomeBooksData,
	HomeShelves,
} from '@models/book.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { formatRelativeTime } from '@shared/utils/relative-time.utils';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';
import { SectionHeaderComponent } from '@ui/molecules/section-header/section-header.component';
import { firstValueFrom } from 'rxjs';
import {
	latestProgressByBook,
	toOngoingCard,
	toReaderHero,
} from './continue-reading';
import { FeaturedCarouselComponent } from './featured-carousel/featured-carousel.component';
import { HistoryHintService } from './history-hint.service';
import { ReadingHistory, Shelf } from './home.models';
import { HomeHeroComponent } from './home-hero/home-hero.component';

const FEATURED_COUNT = 5;
/** The hero plus one full row of "Também em andamento". */
const CONTINUE_READING_COUNT = 8;
/** Same time the API caches the book lists for: asking sooner returns the same. */
const SHELVES_FRESHNESS_MS = 180_000;

interface LoadedShelves {
	books: HomeShelves;
	/** Filters the shelves were requested with. */
	filters: string;
	loadedAt: number;
}

const SHELVES_STATE = makeStateKey<LoadedShelves>('home-shelves');

@Component({
	selector: 'app-home',
	imports: [
		BlurhashComponent,
		BookCardComponent,
		ButtonComponent,
		FeaturedCarouselComponent,
		HomeHeroComponent,
		SectionHeaderComponent,
	],
	providers: [ChapterIndexPipe],
	templateUrl: './home.component.html',
	styleUrl: './home.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
	private readonly bookService = inject(BookService);
	private readonly chapterService = inject(ChapterService);
	private readonly readingProgressService = inject(ReadingProgressService);
	private readonly sensitiveContentService = inject(SensitiveContentService);
	private readonly tagsService = inject(TagsService);
	private readonly userTokenService = inject(UserTokenService);
	private readonly chapterIndexPipe = inject(ChapterIndexPipe);
	private readonly historyHint = inject(HistoryHintService);
	private readonly transferState = inject(TransferState);
	private readonly pendingTasks = inject(PendingTasks);
	private readonly injector = inject(Injector);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	private readonly loaded = signal(
		this.transferState.get(SHELVES_STATE, null),
	);
	/** Undefined until the browser finds out whether there is one. */
	private readonly history = signal<ReadingHistory | null | undefined>(
		undefined,
	);
	/**
	 * On the first visit with a history there is no hint of it, so the shelf goes
	 * to the end, once, instead of pushing down the ones already on screen.
	 */
	private readonly ongoingLast = signal(false);
	/** Off when the hero takes the place of its own cover, already painted. */
	protected readonly heroFadesIn = signal(true);
	private readonly failed = signal(false);
	private lastLoad = 0;

	protected readonly placeholders = [1, 2, 3, 4, 5, 6, 7];
	protected readonly slide = signal(0);

	readonly hero = computed(() => this.history()?.hero ?? null);
	readonly historyPending = computed(() => this.history() === undefined);
	readonly featured = computed(
		() => this.loaded()?.books.latestUpdated.slice(0, FEATURED_COUNT) ?? [],
	);
	readonly backdrop = computed<BookSummary | undefined>(
		() => this.hero()?.book ?? this.featured()[this.slide()],
	);
	readonly shelves = computed<Shelf[]>(() => {
		const books = this.loaded()?.books;
		const ongoing: Shelf = {
			title: 'Também em andamento',
			cards: this.history()?.ongoing ?? [],
		};
		const discovery: Shelf[] = [
			{
				title: 'Atualizações Recentes',
				orderBy: 'updatedAt',
				cards: (books?.latestUpdated ?? []).map((book) => ({
					book,
					meta: updateSummary(book),
				})),
			},
			{
				title: 'Novidades no Gatuno',
				orderBy: 'createdAt',
				cards: (books?.recentlyAdded ?? []).map((book) => ({
					book,
					meta: chapterCount(book, 'capítulos'),
				})),
			},
		];
		const shelves = this.ongoingLast()
			? [...discovery, ongoing]
			: [ongoing, ...discovery];
		return shelves.filter((shelf) => shelf.cards.length > 0);
	});
	readonly loading = computed(() => !this.loaded() && !this.failed());
	readonly showError = computed(() => !this.loaded() && this.failed());
	readonly empty = computed(
		() => !!this.loaded() && !this.hero() && this.shelves().length === 0,
	);

	private readonly filters = computed(() =>
		JSON.stringify([
			this.userTokenService.userIdSignal(),
			this.sensitiveContentService.allowContentSignal(),
			this.tagsService.excludedTagsSignal(),
		]),
	);

	constructor() {
		inject(MetaDataService).setMetaData({
			title: 'Home',
			description:
				'Bem-vindo ao Gatuno. Explore os últimos lançamentos e continue sua leitura.',
		});
		this.historyHint.apply();

		effect(() => {
			this.filters();
			untracked(() => this.load());
		});
	}

	load() {
		this.pendingTasks.run(() => this.loadHome());
	}

	private async loadHome() {
		const load = ++this.lastLoad;
		const isStale = () => load !== this.lastLoad;
		const filters = this.filters();
		this.failed.set(false);

		const progress = await this.readProgress();
		if (isStale()) return;
		if (this.isBrowser && progress.length === 0) this.setHistory(null);

		const history = this.loadHistory(progress, isStale);
		// Shelves already on screen can wait, so the cover being read loads first.
		if (this.loaded()) await history;
		if (isStale()) return;
		await Promise.all([history, this.loadShelves(filters, isStale)]);
	}

	private async loadShelves(filters: string, isStale: () => boolean) {
		if (this.hasFreshShelves(filters)) return;

		try {
			const { shelves } = await firstValueFrom(
				this.bookService.getHomeBooksData({
					includeShelves: true,
					continueReadingIds: [],
				}),
			);
			if (isStale() || !shelves) return;
			this.setShelves({ books: shelves, filters, loadedAt: Date.now() });
		} catch (error) {
			if (isStale()) return;
			console.error('Erro ao carregar a home', error);
			// The browser tries again, so the server leaves the page loading.
			if (this.isBrowser) this.failed.set(true);
		}
	}

	private async loadHistory(
		progress: ReadingProgress[],
		isStale: () => boolean,
	) {
		if (progress.length === 0) return;

		try {
			const data = await firstValueFrom(
				this.bookService.getHomeBooksData({
					includeShelves: false,
					continueReadingIds: progress.map((p) => p.bookId),
					readStatesOf: this.userTokenService.hasValidAccessToken
						? progress[0].bookId
						: undefined,
				}),
			);
			if (isStale()) return;
			// The chapters bring all of their pages, too much for the covers to wait for.
			if (this.historyPending()) {
				this.setHistory(this.buildHistory(data, progress, []));
				await this.nextRender();
			}

			const chapters = await this.loadChapters(
				progress.map((p) => p.chapterId),
			);
			if (isStale()) return;
			this.setHistory(this.buildHistory(data, progress, chapters));
		} catch (error) {
			if (isStale()) return;
			console.error('Erro ao carregar o histórico de leitura', error);
			if (this.historyPending()) this.history.set(null);
		}
	}

	private async readProgress(): Promise<ReadingProgress[]> {
		if (!this.isBrowser) return [];
		try {
			const progress = await this.readingProgressService.getAllProgress(
				this.userTokenService.userIdSignal() ?? undefined,
			);
			return latestProgressByBook(progress).slice(
				0,
				CONTINUE_READING_COUNT,
			);
		} catch (error) {
			console.error('Erro ao ler o histórico de leitura', error);
			return [];
		}
	}

	private async loadChapters(ids: string[]): Promise<Chapter[]> {
		if (ids.length === 0) return [];
		try {
			return await firstValueFrom(
				this.chapterService.getChaptersBatch(ids),
			);
		} catch (error) {
			console.error('Erro ao carregar os capítulos em leitura', error);
			return [];
		}
	}

	private buildHistory(
		data: HomeBooksData,
		progress: ReadingProgress[],
		chapters: Chapter[],
	): ReadingHistory | null {
		const entries = data.continueReading.flatMap((book) => {
			const position = progress.find((p) => p.bookId === book.id);
			if (!position) return [];
			return {
				book,
				progress: position,
				chapter: chapters.find((c) => c.id === position.chapterId),
			};
		});
		const [current, ...ongoing] = entries;
		if (!current) return null;

		const formatIndex = (index: number) =>
			this.chapterIndexPipe.transform(index);
		const readStates =
			current.book.id === progress[0].bookId ? data.readStates : [];

		return {
			hero: toReaderHero(current, readStates, formatIndex),
			ongoing: ongoing.map((entry) => toOngoingCard(entry, formatIndex)),
		};
	}

	private nextRender(): Promise<void> {
		return new Promise((resolve) =>
			afterNextRender(() => resolve(), { injector: this.injector }),
		);
	}

	private hasFreshShelves(filters: string): boolean {
		const loaded = this.loaded();
		return (
			loaded?.filters === filters &&
			Date.now() - loaded.loadedAt < SHELVES_FRESHNESS_MS
		);
	}

	private setShelves(shelves: LoadedShelves) {
		this.loaded.set(shelves);
		this.slide.set(0);
		if (!this.isBrowser) this.transferState.set(SHELVES_STATE, shelves);
	}

	private setHistory(history: ReadingHistory | null) {
		if (this.historyPending()) {
			this.ongoingLast.set(
				!!this.loaded() && !this.historyHint.reservesShelf(),
			);
			this.heroFadesIn.set(
				!this.historyHint.showsHeroCover(
					history?.hero.book.cover ?? null,
				),
			);
		}
		this.history.set(history);
		// Only after the render, or the carousel would flash before the hero.
		afterNextRender(
			() =>
				this.historyHint.remember(
					history &&
						(history.ongoing.length > 0
							? 'hero-and-shelf'
							: 'hero'),
					history
						? [history.hero, ...history.ongoing].map(
								({ book }) => book.cover,
							)
						: [],
				),
			{ injector: this.injector },
		);
	}
}

function chapterCount(book: BookSummary, plural: string): string | null {
	if (book.totalChapters < 1) return null;
	return book.totalChapters === 1
		? '1 capítulo'
		: `${book.totalChapters} ${plural}`;
}

function updateSummary(book: BookSummary): string {
	return [chapterCount(book, 'caps.'), formatRelativeTime(book.updatedAt)]
		.filter(Boolean)
		.join(' · ');
}
