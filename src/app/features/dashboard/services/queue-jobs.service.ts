import { Injectable, inject } from '@angular/core';
import { BookService } from '@features/books/services/book.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { chapterTitle } from '@features/reading/utils/chapter-title';
import {
	JobQueue,
	ProcessingRequest,
	QueueInfo,
	QueueJob,
	QueueJobInfo,
	ScraperWork,
	WorkState,
} from '@models/dashboard.models';
import { catchError, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { DashboardService } from './dashboard.service';

type JobNames = Pick<QueueJob, 'bookId' | 'bookTitle' | 'chapter'>;

/** Scraping jobs only say which chapter they are about in their own id. */
const CHAPTER_JOB_ID = /^(?:chapter-scraping|fix-chapter)-(.+)$/;

const chapterIdOf = (job: QueueJobInfo): string | null =>
	job.chapterId ?? CHAPTER_JOB_ID.exec(job.id)?.[1] ?? null;

@Injectable({
	providedIn: 'root',
})
export class QueueJobsService {
	private readonly dashboardService = inject(DashboardService);
	private readonly bookService = inject(BookService);
	private readonly chapterService = inject(ChapterService);

	/** By book or chapter id, as the queues are read again every few seconds. */
	private readonly names = new Map<string, JobNames>();

	getQueues(): Observable<JobQueue[]> {
		return this.dashboardService
			.getQueueStats()
			.pipe(
				switchMap((queues) =>
					this.loadNames(queues).pipe(
						map(() =>
							queues.map((queue) => this.toJobQueue(queue)),
						),
					),
				),
			);
	}

	getScraperWork(request: ProcessingRequest): Observable<ScraperWork> {
		return this.dashboardService.getProcessingChapters(request).pipe(
			map(({ data, metadata, sites }) => ({
				jobs: data.map((chapter) => ({
					id: chapter.id,
					state: 'active' as const,
					bookId: chapter.bookId,
					bookTitle: chapter.bookTitle,
					chapter: {
						index: chapter.index,
						title: chapterTitle({ title: chapter.title ?? '' }),
					},
					site: chapter.site,
					since: Date.parse(chapter.updatedAt),
				})),
				total: metadata.total,
				lastPage: metadata.lastPage,
				sites,
			})),
		);
	}

	private loadNames(queues: QueueInfo[]): Observable<unknown> {
		const chapterIds = new Set<string>();
		const bookIds = new Set<string>();
		for (const { activeJobs, pendingJobs } of queues) {
			for (const job of [...activeJobs, ...pendingJobs]) {
				const chapterId = chapterIdOf(job);
				if (chapterId) chapterIds.add(chapterId);
				else if (job.bookId) bookIds.add(job.bookId);
			}
		}
		return forkJoin([
			this.loadChapterNames([...chapterIds]),
			this.loadBookNames([...bookIds]),
		]);
	}

	private loadChapterNames(ids: string[]): Observable<unknown> {
		const missing = ids.filter((id) => !this.names.has(id));
		if (!missing.length) return of(null);

		return this.chapterService.getChaptersBatch(missing).pipe(
			map((chapters) => {
				for (const chapter of chapters) {
					this.names.set(chapter.id, {
						bookId: chapter.bookId,
						bookTitle: chapter.bookTitle,
						chapter: {
							index: Number(chapter.index),
							title: chapterTitle(chapter),
						},
					});
				}
			}),
			catchError(() => of(null)),
		);
	}

	private loadBookNames(ids: string[]): Observable<unknown> {
		const missing = ids.filter((id) => !this.names.has(id));
		if (!missing.length) return of(null);

		return this.bookService.getBooksByIds(missing).pipe(
			map((books) => {
				for (const { id, title } of books) {
					this.names.set(id, {
						bookId: id,
						bookTitle: title,
						chapter: null,
					});
				}
			}),
			catchError(() => of(null)),
		);
	}

	private toJobQueue({
		name,
		counts,
		activeJobs,
		pendingJobs,
	}: QueueInfo): JobQueue {
		return {
			name,
			counts,
			jobs: [
				...activeJobs.map((job) => this.toJob(job, 'active')),
				// The waiting jobs come first; the API does not mark the scheduled ones.
				...pendingJobs.map((job, index) =>
					this.toJob(
						job,
						index < counts.waiting ? 'waiting' : 'delayed',
					),
				),
			],
		};
	}

	private toJob(job: QueueJobInfo, state: WorkState): QueueJob {
		const names = this.names.get(chapterIdOf(job) ?? job.bookId ?? '');
		return {
			id: job.id,
			state,
			bookId: names?.bookId ?? job.bookId,
			bookTitle: names?.bookTitle ?? null,
			chapter: names?.chapter ?? null,
		};
	}
}
