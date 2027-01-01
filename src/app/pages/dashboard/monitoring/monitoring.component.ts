import { isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NotificationService } from '@core/services/notification/notification.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { LoadErrorComponent } from '@features/dashboard/components/load-error/load-error.component';
import { NumberCardComponent } from '@features/dashboard/components/number-card/number-card.component';
import { WorkRowComponent } from '@features/dashboard/components/work-row/work-row.component';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { QueueJobsService } from '@features/dashboard/services/queue-jobs.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import {
	JobQueue,
	QueueCounts,
	RecentQueueEvent,
	ScraperWork,
	WorkState,
} from '@models/dashboard.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { QueueLabelPipe } from '@shared/utils/pipes/queue-label-pipe';
import { TimeAgoPipe } from '@shared/utils/pipes/time-ago-pipe';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import {
	catchError,
	exhaustMap,
	finalize,
	map,
	merge,
	of,
	Subject,
	switchMap,
	timer,
} from 'rxjs';

const REFRESH_INTERVAL = 10_000;
const MAX_EVENTS = 20;
const SCRAPER_PAGE = 10;

const NUMBERS: { label: string; count: keyof QueueCounts }[] = [
	{ label: 'Em execução', count: 'active' },
	{ label: 'Na fila', count: 'waiting' },
	{ label: 'Agendados', count: 'delayed' },
	{ label: 'Concluídos', count: 'completed' },
	{ label: 'Falharam', count: 'failed' },
];

@Component({
	selector: 'app-monitoring',
	imports: [
		ButtonComponent,
		ChapterIndexPipe,
		LoadErrorComponent,
		NumberCardComponent,
		QueueLabelPipe,
		SelectComponent,
		SettingsPageComponent,
		SettingsSectionComponent,
		TimeAgoPipe,
		WorkRowComponent,
	],
	templateUrl: './monitoring.component.html',
	styleUrl: './monitoring.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonitoringComponent {
	private readonly dashboardService = inject(DashboardService);
	private readonly queueJobsService = inject(QueueJobsService);
	private readonly notificationService = inject(NotificationService);
	private readonly mqttService = inject(MqttService);

	/** Undefined until they load. */
	readonly queues = signal<JobQueue[] | undefined>(undefined);
	readonly scraper = signal<ScraperWork | undefined>(undefined);
	private readonly queuesFailed = signal(false);
	private readonly scraperFailed = signal(false);
	readonly loadFailed = computed(
		() => this.queuesFailed() || this.scraperFailed(),
	);
	readonly updatingAll = signal(false);
	readonly events = signal<RecentQueueEvent[]>([]);
	readonly now = signal(Date.now());

	/** Empty for every site. */
	readonly site = signal('');
	readonly page = signal(1);

	readonly numbers = computed(() => [
		{
			label: 'No scraper',
			value: this.scraper()?.sites.reduce(
				(sum, { count }) => sum + count,
				0,
			),
		},
		...NUMBERS.map(({ label, count }) => ({
			label,
			value: this.queues()?.reduce(
				(sum, { counts }) => sum + counts[count],
				0,
			),
		})),
	]);

	readonly siteOptions = computed(() => {
		const sites = (this.scraper()?.sites ?? []).flatMap(
			({ site, count }) => (site ? [{ site, count }] : []),
		);
		const chosen = this.site();
		// The chosen site stays in the list when its last chapter is done.
		if (chosen && !sites.some(({ site }) => site === chosen)) {
			sites.push({ site: chosen, count: 0 });
		}
		return [
			{ value: '', label: 'Todos os sites' },
			...sites.map(({ site, count }) => ({
				value: site,
				label: `${site} (${count})`,
			})),
		];
	});

	readonly scraperSummary = computed(() => {
		const total = this.scraper()?.total;
		if (total === undefined) return 'Carregando…';
		if (!total) {
			return this.site()
				? 'Nenhum capítulo deste site no scraper.'
				: 'Nenhum capítulo no scraper.';
		}
		return `${total} ${total === 1 ? 'capítulo enviado' : 'capítulos enviados'} e ainda sem resposta, do mais antigo ao mais novo.`;
	});

	private readonly refresh$ = new Subject<void>();
	private readonly refreshScraper$ = new Subject<void>();

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

		merge(timer(0, REFRESH_INTERVAL), this.refresh$)
			.pipe(
				// Many events can arrive together: one request at a time is enough.
				exhaustMap(() =>
					this.queueJobsService
						.getQueues()
						.pipe(catchError(() => of(null))),
				),
				takeUntilDestroyed(),
			)
			.subscribe((queues) => {
				this.now.set(Date.now());
				this.queuesFailed.set(!queues);
				if (queues) this.queues.set(queues);
			});

		merge(timer(0, REFRESH_INTERVAL), this.refreshScraper$)
			.pipe(
				// A change of site or page replaces the request of the previous one.
				switchMap(() =>
					this.queueJobsService
						.getScraperWork({
							page: this.page(),
							limit: SCRAPER_PAGE,
							...(this.site() && { site: this.site() }),
						})
						.pipe(catchError(() => of(null))),
				),
				takeUntilDestroyed(),
			)
			.subscribe((work) => {
				this.now.set(Date.now());
				this.scraperFailed.set(!work);
				if (!work) return;
				this.scraper.set(work);
				// The list shrinks while the scraper answers.
				if (this.page() > work.lastPage) this.goToPage(work.lastPage);
			});

		if (!this.mqttService.isConnected()) this.mqttService.connect();
		merge(
			this.eventsOf(this.mqttService.bookUpdateStarted$, 'active'),
			this.eventsOf(this.mqttService.bookUpdateCompleted$, 'completed'),
			this.eventsOf(this.mqttService.bookUpdateFailed$, 'failed'),
		)
			.pipe(takeUntilDestroyed())
			.subscribe((event) => {
				this.now.set(Date.now());
				this.events.update((events) =>
					[event, ...events].slice(0, MAX_EVENTS),
				);
				this.refresh();
			});
	}

	refresh(): void {
		this.refresh$.next();
		this.refreshScraper$.next();
	}

	filterBySite(site: string): void {
		this.site.set(site);
		this.goToPage(1);
	}

	goToPage(page: number): void {
		this.page.set(page);
		this.refreshScraper$.next();
	}

	updateAll(): void {
		if (this.updatingAll()) return;

		this.updatingAll.set(true);
		this.dashboardService
			.forceUpdateAll()
			.pipe(finalize(() => this.updatingAll.set(false)))
			.subscribe({
				next: () => {
					this.notificationService.success(
						'Os livros entraram na fila de atualização.',
					);
					this.refresh();
				},
				error: () =>
					this.notificationService.error(
						'Não foi possível atualizar os livros. Tente de novo.',
					),
			});
	}

	summary({ active, waiting, delayed }: QueueCounts): string {
		const parts = [
			active && `${active} em execução`,
			waiting && `${waiting} na fila`,
			delayed && `${delayed} ${delayed === 1 ? 'agendado' : 'agendados'}`,
		].filter((part) => typeof part === 'string');
		if (!parts.length) return 'Nada nesta fila.';
		return `${new Intl.ListFormat('pt-BR').format(parts)}.`;
	}

	private eventsOf(
		events$: MqttService['bookUpdateStarted$'],
		state: WorkState,
	) {
		return events$.pipe(
			map(
				({
					jobId,
					bookId,
					bookTitle,
					timestamp,
				}): RecentQueueEvent => ({
					id: jobId,
					bookId,
					bookTitle,
					timestamp,
					state,
				}),
			),
		);
	}
}
