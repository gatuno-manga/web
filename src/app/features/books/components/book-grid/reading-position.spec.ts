import { BookList } from '@models/book.models';
import { readingPosition } from './reading-position';

const position = (book: Partial<BookList>) =>
	readingPosition(book as BookList, String);
const at = (index: number) => ({
	chaptersRead: 1,
	lastChapter: { index, languageCode: 'pt-BR' },
});

describe('readingPosition', () => {
	it('counts the chapters of the language being read', () => {
		expect(
			position({
				readingProgress: at(30),
				totalChapters: 200,
				chaptersPerLanguage: [
					{ language: 'en-US', count: 200 },
					{ language: 'pt-BR', count: 60 },
				],
			}),
		).toEqual({ label: 'Cap. 30 de 60', ratio: 0.5 });
	});

	it('leaves the total out when the numbering goes past it', () => {
		expect(
			position({ readingProgress: at(66), totalChapters: 40 }),
		).toEqual({ label: 'Cap. 66', ratio: 1 });
	});

	it('is null for a visitor and for a book not started', () => {
		expect(position({})).toBeNull();
		expect(
			position({
				readingProgress: { chaptersRead: 0, lastChapter: null },
			}),
		).toBeNull();
	});
});
