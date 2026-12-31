import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { QueueJobsService } from '@features/dashboard/services/queue-jobs.service';
import { UpdateStartedEvent } from '@models/book-events.model';
import { JobQueue } from '@models/dashboard.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
import { MonitoringComponent } from './monitoring.component';

const queueWith = (waiting: number): JobQueue => ({
	name: 'book-update-queue',
	counts: { active: 1, waiting, delayed: 1, completed: 5, failed: 2 },
	jobs: [],
});

describe('MonitoringComponent', () => {
	let fixture: ComponentFixture<MonitoringComponent>;
	let queues: jasmine.SpyObj<QueueJobsService>;
	let dashboard: jasmine.SpyObj<DashboardService>;
	let started$: Subject<UpdateStartedEvent>;
	let failed$: Subject<UpdateStartedEvent>;

	const root = () => fixture.nativeElement as HTMLElement;
	const event = (bookTitle: string): UpdateStartedEvent => ({
		jobId: 'j1',
		bookId: 'b1',
		bookTitle,
		timestamp: Date.now(),
	});

	beforeEach(() => {
		jasmine.clock().install();
		jasmine.clock().mockDate();
		started$ = new Subject();
		failed$ = new Subject();
		queues = jasmine.createSpyObj<QueueJobsService>('QueueJobsService', [
			'getQueues',
		]);
		queues.getQueues.and.returnValue(of([queueWith(2)]));
		dashboard = jasmine.createSpyObj<DashboardService>('DashboardService', [
			'forceUpdateAll',
		]);
		TestBed.configureTestingModule({
			imports: [MonitoringComponent, SharedTestingModule],
			providers: [
				{ provide: QueueJobsService, useValue: queues },
				{ provide: DashboardService, useValue: dashboard },
				{
					provide: MqttService,
					useValue: {
						isConnected: () => true,
						bookUpdateStarted$: started$,
						bookUpdateCompleted$: new Subject(),
						bookUpdateFailed$: failed$,
					},
				},
			],
		});
		fixture = TestBed.createComponent(MonitoringComponent);
		jasmine.clock().tick(0);
		fixture.detectChanges();
	});

	afterEach(() => {
		fixture.destroy();
		jasmine.clock().uninstall();
	});

	it('refreshes on its own while it is open', () => {
		expect(root().textContent).toContain(
			'1 em execução, 2 na fila e 1 agendado.',
		);

		queues.getQueues.and.returnValue(of([queueWith(7)]));
		jasmine.clock().tick(10_000);
		fixture.detectChanges();

		expect(root().textContent).toContain('7 na fila');
	});

	it('keeps the last queues and goes on trying when a refresh fails', () => {
		queues.getQueues.and.returnValue(
			throwError(() => new Error('offline')),
		);
		jasmine.clock().tick(10_000);
		fixture.detectChanges();
		expect(root().textContent).toContain('2 na fila');
		expect(root().querySelector('app-load-error')).not.toBeNull();

		queues.getQueues.and.returnValue(of([queueWith(7)]));
		jasmine.clock().tick(10_000);
		fixture.detectChanges();
		expect(root().textContent).toContain('7 na fila');
		expect(root().querySelector('app-load-error')).toBeNull();
	});

	it('lists the newest event first', () => {
		started$.next(event('Primeiro'));
		failed$.next(event('Segundo'));
		fixture.detectChanges();

		const rows = Array.from(
			root().querySelectorAll('app-work-row'),
			(row) => row.textContent,
		);
		expect(rows[0]).toMatch(/Segundo.*Falhou/);
		expect(rows[1]).toMatch(/Primeiro.*Processando/);
	});

	it('asks for the update of all books only once at a time', () => {
		const response = new Subject<void>();
		dashboard.forceUpdateAll.and.returnValue(response);
		const error = spyOn(TestBed.inject(NotificationService), 'error');

		fixture.componentInstance.updateAll();
		fixture.componentInstance.updateAll();
		expect(dashboard.forceUpdateAll).toHaveBeenCalledTimes(1);

		response.error(new Error('offline'));
		expect(error).toHaveBeenCalled();
		fixture.componentInstance.updateAll();
		expect(dashboard.forceUpdateAll).toHaveBeenCalledTimes(2);
	});
});
