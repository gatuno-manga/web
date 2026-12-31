import { Chapter } from '@models/book.models';

/** Scraped titles often repeat the number that is already shown. */
export function chapterTitle(chapter: Pick<Chapter, 'title'>): string {
	return (chapter.title ?? '')
		.replace(/^(cap[ií]tulo|cap|chapter|ch)\b\.?\s*\d+([.,]\d+)?/i, '')
		.replace(/^[\s:.–—-]+/, '')
		.replace(/[\s.]+$/, '');
}
