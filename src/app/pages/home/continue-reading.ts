import type { ReadingProgress } from '@features/reading/services/reading-progress.service';
import { BookSummary, Chapter, ChapterReadState } from '@models/book.models';
import { HeroProgress, ReaderHero, ShelfCard } from './home.models';

type FormatIndex = (index: number) => string;

interface ReadingEntry {
	book: BookSummary;
	progress: ReadingProgress;
	/** Undefined when the API could not supply it. */
	chapter?: Chapter;
}

/** Latest reading position of each book, most recently read first. */
export function latestProgressByBook(
	progress: ReadingProgress[],
): ReadingProgress[] {
	const latest = new Map<string, ReadingProgress>();
	const newestFirst = [...progress].sort(
		(a, b) =>
			new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
	);
	for (const entry of newestFirst) {
		if (!latest.has(entry.bookId)) latest.set(entry.bookId, entry);
	}
	return [...latest.values()];
}

export function toReaderHero(
	entry: ReadingEntry,
	readStates: ChapterReadState[],
	formatIndex: FormatIndex,
): ReaderHero {
	const { book, chapter } = entry;
	const hero: ReaderHero = {
		book,
		progress: null,
		continueLink: ['/books', book.id, chapterToOpen(entry)],
	};
	if (!chapter) return hero;

	const number = `Capítulo ${formatIndex(Number(chapter.index))}`;
	const title = chapterTitle(chapter);
	const page = pagePosition(entry);
	const heading = title ? `${number}, ${title}` : number;

	return {
		...hero,
		description:
			(/[!?]$/.test(heading) ? heading : `${heading}.`) +
			(page ? ` Você parou na ${page}.` : ''),
		compactDescription: page ? `${number}, ${page}` : number,
		progress:
			readChapters(readStates, chapter.languageCode) ??
			currentChapter(entry, 'Capítulo', formatIndex),
	};
}

export function toOngoingCard(
	entry: ReadingEntry,
	formatIndex: FormatIndex,
): ShelfCard {
	const position = currentChapter(entry, 'Cap.', formatIndex);
	return {
		book: entry.book,
		meta: position?.label ?? null,
		progress: position?.ratio,
	};
}

function readChapters(
	readStates: ChapterReadState[],
	languageCode: string | undefined,
): HeroProgress | null {
	const known = readStates.filter(
		(state) => state.languageCode === languageCode && state.read !== null,
	);
	if (known.length === 0) return null;

	const read = known.filter((state) => state.read).length;
	return {
		label:
			known.length === 1
				? `${read} de 1 capítulo lido`
				: `${read} de ${known.length} capítulos lidos`,
		ratio: read / known.length,
	};
}

function currentChapter(
	{ book, chapter }: ReadingEntry,
	prefix: string,
	formatIndex: FormatIndex,
): HeroProgress | null {
	if (!chapter) return null;

	const index = Number(chapter.index);
	const total =
		book.chaptersPerLanguage?.find(
			(entry) => entry.language === chapter.languageCode,
		)?.count ?? book.totalChapters;
	const label = `${prefix} ${formatIndex(index)}`;

	// Numbering can run past the chapter count when chapters are missing.
	return index <= total && total > 0
		? { label: `${label} de ${total}`, ratio: index / total }
		: { label, ratio: 1 };
}

function pagePosition({ progress, chapter }: ReadingEntry): string | null {
	const pageCount = chapter?.pages?.length;
	if (!pageCount) return null;
	return `página ${Math.min(progress.pageIndex + 1, pageCount)} de ${pageCount}`;
}

function chapterToOpen({ book, progress, chapter }: ReadingEntry): string {
	const pageCount = chapter?.pages?.length ?? 0;
	const finished = pageCount > 0 && progress.pageIndex >= pageCount - 1;
	// `next` ignores the language, so it is only reliable when there is just one.
	const hasOneLanguage = (book.chaptersPerLanguage?.length ?? 1) <= 1;

	return finished && hasOneLanguage && chapter?.next
		? chapter.next
		: progress.chapterId;
}

/** Scraped titles often repeat the number that is already shown. */
function chapterTitle(chapter: Chapter): string {
	return (chapter.title ?? '')
		.replace(/^(cap[ií]tulo|cap|chapter|ch)\b\.?\s*\d+([.,]\d+)?/i, '')
		.replace(/^[\s:.–—-]+/, '')
		.replace(/[\s.]+$/, '');
}
