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
	WorkState,
} from '@models/dashboard.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { QueueLabelPipe } from '@shared/utils/pipes/queue-label-pipe';
import { TimeAgoPipe } from '@shared/utils/pipes/time-ago-pipe';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import {
	catchError,
	exhaustMap,
	finalize,
	map,
	merge,
	of,
	Subject,
	timer,
} from 'rxjs';

const REFRESH_INTERVAL = 10_000;
const MAX_EVENTS = 20;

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
	readonly loadFailed = signal(false);
	readonly updatingAll = signal(false);
	readonly events = signal<RecentQueueEvent[]>([]);
	readonly now = signal(Date.now());

	readonly numbers = computed(() =>
		NUMBERS.map(({ label, count }) => ({
			label,
			value: this.queues()?.reduce(
				(sum, { counts }) => sum + counts[count],
				0,
			),
		})),
	);

	private readonly refresh$ = new Subject<void>();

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
				this.loadFailed.set(!queues);
				if (queues) this.queues.set(queues);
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
