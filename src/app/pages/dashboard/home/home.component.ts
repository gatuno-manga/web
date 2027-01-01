import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { BookService } from '@features/books/services/book.service';
import { LoadErrorComponent } from '@features/dashboard/components/load-error/load-error.component';
import { NumberCardComponent } from '@features/dashboard/components/number-card/number-card.component';
import { WorkRowComponent } from '@features/dashboard/components/work-row/work-row.component';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { QueueJobsService } from '@features/dashboard/services/queue-jobs.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import {
	DashboardOverview,
	DashboardProgress,
	JobQueue,
	NameCount,
	ScraperWork,
} from '@models/dashboard.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { MultiSelectTagsComponent } from '@ui/organisms/multi-select-tags/multi-select-tags.component';
import { auditTime, catchError, merge, of, Subject, switchMap } from 'rxjs';

const MAX_JOBS = 4;
/** The smallest page that the API accepts. */
const SCRAPER_PAGE = 5;
const BOOKS_STEP = 6;
/** A busy scraper sends many events per second, and each load asks for everything. */
const EVENTS_INTERVAL = 3000;

/** The API uses this name for the books without sensitive content. */
const SAFE_CONTENT = 'safe';
const categoryLabel = (name: string) => (name === SAFE_CONTENT ? 'Safe' : name);

const STATUSES = [
	{ status: 'ready', label: 'Prontos' },
	{ status: 'process', label: 'Processando' },
	{ status: 'error', label: 'Com erro' },
];

const byStatus = (counts: { status: string; count: number }[]) =>
	STATUSES.map(({ status, label }) => ({
		status,
		label,
		count: counts.find((item) => item.status === status)?.count ?? 0,
	}));

/** Each count with its share of the biggest one, from 0 to 1. */
const ranking = (counts: NameCount[]) => {
	const items = [...counts].sort((a, b) => b.count - a.count);
	return items.map((item) => ({
		...item,
		share: item.count / (items[0].count || 1),
	}));
};

@Component({
	selector: 'app-home',
	imports: [
		ChapterIndexPipe,
		DecimalPipe,
		ImageFallbackDirective,
		LoadErrorComponent,
		MultiSelectTagsComponent,
		NumberCardComponent,
		RouterLink,
		SettingsPageComponent,
		SettingsSectionComponent,
		WorkRowComponent,
	],
	templateUrl: './home.component.html',
	styleUrl: './home.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
	private readonly dashboardService = inject(DashboardService);
	private readonly queueJobsService = inject(QueueJobsService);
	private readonly bookService = inject(BookService);
	private readonly mqttService = inject(MqttService);
	private readonly userTokenService = inject(UserTokenService);

	/** Undefined until they load. */
	readonly overview = signal<DashboardOverview | undefined>(undefined);
	readonly books = signal<DashboardProgress['books'] | undefined>(undefined);
	readonly queues = signal<JobQueue[] | undefined>(undefined);
	readonly scraper = signal<ScraperWork | undefined>(undefined);
	readonly loadFailed = signal(false);

	private readonly booksShown = signal(BOOKS_STEP);
	private readonly covers = signal<
		ReadonlyMap<string, { cover: string; dominantColor?: string }>
	>(new Map());
	readonly visibleBooks = computed(() =>
		this.books()
			?.slice(0, this.booksShown())
			.map((book) => ({ ...book, ...this.covers().get(book.id) })),
	);
	readonly hiddenBooks = computed(() =>
		Math.max((this.books()?.length ?? 0) - this.booksShown(), 0),
	);
	readonly booksSummary = computed(() => {
		const total = this.books()?.length;
		if (total === undefined) return undefined;
		if (!total) return 'Nenhum livro em processamento.';
		return total === 1 ? '1 livro.' : `${total} livros.`;
	});

	/** The categories that the top tags are counted in; empty for every book. */
	readonly tagsFilter = signal<string[]>([]);
	/** Undefined without a filter, null when it could not be applied. */
	private readonly filteredTags = signal<NameCount[] | null | undefined>(
		undefined,
	);
	readonly categories = computed(() => {
		const names =
			this.overview()?.sensitiveContent.map(({ name }) => name) ?? [];
		return names
			.sort(
				(a, b) =>
					Number(b === SAFE_CONTENT) - Number(a === SAFE_CONTENT) ||
					a.localeCompare(b),
			)
			.map((name) => ({ id: name, name: categoryLabel(name) }));
	});

	readonly work = computed(() => {
		const queues = this.queues();
		const scraper = this.scraper();
		if (!queues || !scraper) return null;

		const jobs = queues.flatMap(({ name, jobs }) =>
			jobs.map((job) => ({ ...job, queue: name })),
		);
		const active = queues.reduce(
			(sum, { counts }) => sum + counts.active,
			0,
		);
		const pending = queues.reduce(
			(sum, { counts }) => sum + counts.waiting + counts.delayed,
			0,
		);
		const parts = [
			scraper.total && `${scraper.total} no scraper`,
			active && `${active} em execução`,
			pending && `${pending} esperando`,
		].filter((part) => typeof part === 'string');
		return {
			jobs: [
				...jobs.filter(({ state }) => state === 'active'),
				...scraper.jobs.map((job) => ({ ...job, queue: 'scraper' })),
				...jobs.filter(({ state }) => state !== 'active'),
			].slice(0, MAX_JOBS),
			summary: parts.length
				? `${new Intl.ListFormat('pt-BR').format(parts)}.`
				: 'Nada na fila.',
		};
	});

	readonly scraping = computed(() => {
		const overview = this.overview();
		return (
			overview && [
				{
					label: 'Livros',
					total: overview.counts.books,
					parts: byStatus(overview.status.books),
				},
				{
					label: 'Capítulos',
					total: overview.counts.chapters,
					parts: byStatus(overview.status.chapters),
				},
			]
		);
	});

	readonly rankings = computed(() => {
		const overview = this.overview();
		return (
			overview && [
				{
					heading: 'Tags mais usadas',
					description: 'Livros em cada tag.',
					items: ranking(
						this.filteredTags() === undefined
							? overview.tags
							: (this.filteredTags() ?? []),
					),
					empty:
						this.filteredTags() === null
							? 'Não foi possível filtrar as tags.'
							: 'Nenhuma tag.',
					filter: true,
				},
				{
					heading: 'Conteúdo sensível',
					description:
						'Livros em cada categoria. Safe são os que não estão em nenhuma.',
					items: ranking(
						overview.sensitiveContent.map(({ name, count }) => ({
							name: categoryLabel(name),
							count,
						})),
					),
					empty: 'Nenhum livro.',
					filter: false,
				},
			]
		);
	});

	private readonly tagsRequest$ = new Subject<string[]>();

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

		this.tagsRequest$
			.pipe(
				switchMap((names) =>
					names.length
						? this.dashboardService
								.getTopTags(names)
								.pipe(catchError(() => of(null)))
						: of(undefined),
				),
				takeUntilDestroyed(),
			)
			.subscribe((tags) => this.filteredTags.set(tags));

		this.load();

		if (this.userTokenService.isAdmin) {
			merge(
				this.mqttService.bookCreated$,
				this.mqttService.chaptersUpdated$,
				this.mqttService.chapterScrapingCompleted$,
			)
				.pipe(auditTime(EVENTS_INTERVAL), takeUntilDestroyed())
				.subscribe(() => this.load());
			if (!this.mqttService.isConnected()) this.mqttService.connect();
		}
	}

	load(): void {
		this.loadFailed.set(false);
		const error = () => this.loadFailed.set(true);

		this.dashboardService.getOverview().subscribe({
			next: (overview) => this.overview.set(overview),
			error,
		});
		this.queueJobsService
			.getQueues()
			.subscribe({ next: (queues) => this.queues.set(queues), error });
		this.queueJobsService
			.getScraperWork({ page: 1, limit: SCRAPER_PAGE })
			.subscribe({ next: (work) => this.scraper.set(work), error });
		this.dashboardService.getProgressBooks().subscribe({
			next: ({ books }) => {
				this.books.set(books);
				this.loadCovers();
			},
			error,
		});
		if (this.tagsFilter().length) this.filterTags(this.tagsFilter());
	}

	showMoreBooks(): void {
		this.booksShown.update((shown) => shown + BOOKS_STEP);
		this.loadCovers();
	}

	filterTags(categories: string[]): void {
		this.tagsFilter.set(categories);
		this.tagsRequest$.next(categories);
	}

	/** Only of the books on the screen: hundreds can be in process. */
	private loadCovers(): void {
		const missing = (this.visibleBooks() ?? [])
			.map(({ id }) => id)
			.filter((id) => !this.covers().has(id));
		if (!missing.length) return;

		this.bookService
			.getBooksByIds(missing)
			.pipe(catchError(() => of([])))
			.subscribe((details) =>
				this.covers.update(
					(covers) =>
						new Map([
							...covers,
							...details.map(
								({ id, cover, dominantColor }) =>
									[id, { cover, dominantColor }] as const,
							),
						]),
				),
			);
	}
}
