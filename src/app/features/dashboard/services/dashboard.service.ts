import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import {
	DashboardOverview,
	DashboardProgress,
	QueueInfo,
} from '@models/dashboard.models';
import { map, Observable } from 'rxjs';

@Injectable({
	providedIn: 'root',
})
export class DashboardService {
	constructor(private http: HttpClient) {}

	getOverview(): Observable<DashboardOverview> {
		const headers = new HttpHeaders({
			'Cache-Control': 'no-cache, no-store, must-revalidate',
			Pragma: 'no-cache',
			Expires: '0',
		});

		return this.http.get<DashboardOverview>('dashboard/overview', {
			headers,
		});
	}

	getProgressBooks(): Observable<DashboardProgress> {
		return this.http.get<DashboardProgress>('books/dashboard/process-book');
	}

	/** The API answers with the list, although it documents `{ queues }`. */
	getQueueStats(): Observable<QueueInfo[]> {
		return this.http
			.get<QueueInfo[] | { queues: QueueInfo[] }>(
				'books/dashboard/queue-stats',
			)
			.pipe(
				map((stats) => (Array.isArray(stats) ? stats : stats.queues)),
			);
	}

	forceUpdateAll(): Observable<void> {
		return this.http.post<void>('books/check-all-updates', {});
	}
}
