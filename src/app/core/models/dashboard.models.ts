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
	sensitiveContent: { name: string; count: number }[];
	tags: { name: string; count: number }[];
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

export interface RecentQueueEvent {
	id: string;
	bookId: string;
	bookTitle: string;
	timestamp: number;
	state: WorkState;
}
