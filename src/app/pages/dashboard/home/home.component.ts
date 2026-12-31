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
} from '@models/dashboard.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { catchError, map, merge, of, switchMap } from 'rxjs';

const MAX_JOBS = 4;

const STATUSES = [
	{ status: 'ready', label: 'Prontos' },
	{ status: 'process', label: 'Processando' },
	{ status: 'error', label: 'Com erro' },
];

type Counted = { name: string; count: number };

const byStatus = (counts: { status: string; count: number }[]) =>
	STATUSES.map(({ status, label }) => ({
		status,
		label,
		count: counts.find((item) => item.status === status)?.count ?? 0,
	}));

/** Each count with its share of the biggest one, from 0 to 1. */
const ranking = (counts: Counted[]) => {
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
	readonly loadFailed = signal(false);

	readonly work = computed(() => {
		const queues = this.queues();
		if (!queues) return null;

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
		return {
			jobs: [
				...jobs.filter(({ state }) => state === 'active'),
				...jobs.filter(({ state }) => state !== 'active'),
			].slice(0, MAX_JOBS),
			summary:
				active + pending
					? `${active} em execução e ${pending} esperando.`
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
					items: ranking(overview.tags),
				},
				{
					heading: 'Conteúdo sensível',
					description: 'Livros em cada categoria.',
					items: ranking(overview.sensitiveContent),
				},
			]
		);
	});

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

		this.load();

		if (this.userTokenService.isAdmin) {
			merge(
				this.mqttService.bookCreated$,
				this.mqttService.chaptersUpdated$,
				this.mqttService.chapterScrapingCompleted$,
			)
				.pipe(takeUntilDestroyed())
				.subscribe(() => this.load());
			if (!this.mqttService.isConnected()) this.mqttService.connect();
		}
	}

	load(): void {
		this.loadFailed.set(false);
		const error = () => this.loadFailed.set(true);

		this.dashboardService
			.getOverview()
			.subscribe({
				next: (overview) => this.overview.set(overview),
				error,
			});
		this.queueJobsService
			.getQueues()
			.subscribe({ next: (queues) => this.queues.set(queues), error });
		this.dashboardService
			.getProgressBooks()
			.pipe(switchMap(({ books }) => this.withCovers(books)))
			.subscribe({ next: (books) => this.books.set(books), error });
	}

	private withCovers(books: DashboardProgress['books']) {
		return this.bookService.getBooksByIds(books.map(({ id }) => id)).pipe(
			map((details) =>
				books.map((book) => {
					const detail = details.find(({ id }) => id === book.id);
					if (!detail) return book;
					const { cover, dominantColor } = detail;
					return { ...book, cover, dominantColor };
				}),
			),
			catchError(() => of(books)),
		);
	}
}
