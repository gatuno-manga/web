import { BookList } from '@models/book.models';

/** Last chapter opened by the reader, or null for a book not started. */
export function readingPosition(
	book: BookList,
	formatIndex: (index: number) => string,
): { label: string; ratio: number } | null {
	const chapter = book.readingProgress?.lastChapter;
	if (!chapter) return null;

	const index = Number(chapter.index);
	const total =
		book.chaptersPerLanguage?.find(
			({ language }) => language === chapter.languageCode,
		)?.count ??
		book.totalChapters ??
		0;
	const label = `Cap. ${formatIndex(index)}`;

	// Numbering can run past the chapter count when chapters are missing.
	return index <= total && total > 0
		? { label: `${label} de ${total}`, ratio: index / total }
		: { label, ratio: 1 };
}
