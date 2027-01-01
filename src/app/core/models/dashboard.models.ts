import { PageRequest, Paginated } from './miscellaneous.models';

export interface NameCount {
	name: string;
	count: number;
}

export interface DashboardOverview {
	counts: {
		books: number;
		chapters: number;
		users: number;
		pages: number;
		tags: number;
		authors: number;
		sensitiveContent: number;
	};
	status: {
		books: { status: string; count: number }[];
		chapters: { status: string; count: number }[];
	};
	/** Books in each category; `safe` counts the ones in none. */
	sensitiveContent: NameCount[];
	tags: NameCount[];
}

export interface DashboardProgress {
	totalChapters: number;
	processingChapters: number;
	books: {
		id: string;
		title: string;
		cover: string;
		blurHash?: string;
		dominantColor?: string;
	}[];
}

// ── Queue Stats ─────────────────────────────────────────────

export interface QueueCounts {
	waiting: number;
	active: number;
	completed: number;
	failed: number;
	delayed: number;
}

export interface QueueJobInfo {
	id: string;
	bookId: string | null;
	chapterId: string | null;
}

export interface QueueInfo {
	name: string;
	counts: QueueCounts;
	activeJobs: QueueJobInfo[];
	pendingJobs: QueueJobInfo[];
}

export type WorkState =
	| 'active'
	| 'waiting'
	| 'delayed'
	| 'completed'
	| 'failed';

/** A job of a queue with the names that the API leaves out. */
export interface QueueJob {
	id: string;
	state: WorkState;
	bookId: string | null;
	bookTitle: string | null;
	chapter: { index: number; title: string } | null;
}

export interface JobQueue {
	name: string;
	counts: QueueCounts;
	jobs: QueueJob[];
}

/** A chapter sent to the scraper, which works outside the queues of the API. */
interface ProcessingChapter {
	id: string;
	title: string | null;
	index: number;
	bookId: string;
	bookTitle: string;
	site: string | null;
	/** When it was sent, as an ISO date. */
	updatedAt: string;
}

interface SiteCount {
	site: string | null;
	count: number;
}

export interface ProcessingChapters extends Paginated<ProcessingChapter> {
	/** Every site with chapters in process, whatever the filter. */
	sites: SiteCount[];
}

export interface ProcessingRequest extends PageRequest {
	site?: string;
}

export interface ScraperJob extends QueueJob {
	site: string | null;
	since: number;
}

export interface ScraperWork {
	jobs: ScraperJob[];
	total: number;
	lastPage: number;
	sites: SiteCount[];
}

export interface RecentQueueEvent {
	id: string;
	bookId: string;
	bookTitle: string;
	timestamp: number;
	state: WorkState;
}
