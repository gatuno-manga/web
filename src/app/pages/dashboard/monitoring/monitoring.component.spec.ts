import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { QueueJobsService } from '@features/dashboard/services/queue-jobs.service';
import { UpdateStartedEvent } from '@models/book-events.model';
import { JobQueue } from '@models/dashboard.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { MonitoringComponent } from './monitoring.component';

const queueWith = (waiting: number): JobQueue => ({
	name: 'book-update-queue',
	counts: { active: 1, waiting, delayed: 1, completed: 5, failed: 2 },
	jobs: [],
});

describe('MonitoringComponent', () => {
	let fixture: ComponentFixture<MonitoringComponent>;
	let queues: MockedObject<QueueJobsService>;
	let dashboard: MockedObject<DashboardService>;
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
		vi.useFakeTimers();
		vi.setSystemTime(new Date());
		started$ = new Subject();
		failed$ = new Subject();
		queues = {
			getQueues: vi.fn().mockName('QueueJobsService.getQueues'),
		} as unknown as MockedObject<QueueJobsService>;
		queues.getQueues.mockReturnValue(of([queueWith(2)]));
		dashboard = {
			forceUpdateAll: vi.fn().mockName('DashboardService.forceUpdateAll'),
		} as unknown as MockedObject<DashboardService>;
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
		vi.advanceTimersByTime(0);
		fixture.detectChanges();
	});

	afterEach(() => {
		fixture.destroy();
		vi.useRealTimers();
	});

	it('refreshes on its own while it is open', () => {
		expect(root().textContent).toContain(
			'1 em execução, 2 na fila e 1 agendado.',
		);

		queues.getQueues.mockReturnValue(of([queueWith(7)]));
		vi.advanceTimersByTime(10000);
		fixture.detectChanges();

		expect(root().textContent).toContain('7 na fila');
	});

	it('keeps the last queues and goes on trying when a refresh fails', () => {
		queues.getQueues.mockReturnValue(
			throwError(() => new Error('offline')),
		);
		vi.advanceTimersByTime(10000);
		fixture.detectChanges();
		expect(root().textContent).toContain('2 na fila');
		expect(root().querySelector('app-load-error')).not.toBeNull();

		queues.getQueues.mockReturnValue(of([queueWith(7)]));
		vi.advanceTimersByTime(10000);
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
		dashboard.forceUpdateAll.mockReturnValue(response);
		const error = vi
			.spyOn(TestBed.inject(NotificationService), 'error')
			.mockReturnValue(undefined as never);

		fixture.componentInstance.updateAll();
		fixture.componentInstance.updateAll();
		expect(dashboard.forceUpdateAll).toHaveBeenCalledTimes(1);

		response.error(new Error('offline'));
		expect(error).toHaveBeenCalled();
		fixture.componentInstance.updateAll();
		expect(dashboard.forceUpdateAll).toHaveBeenCalledTimes(2);
	});
});
