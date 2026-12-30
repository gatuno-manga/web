import { ReadingProgress } from '@features/reading/services/reading-progress.service';
import { BookSummary, Chapter } from '@models/book.models';
import {
	latestProgressByBook,
	toOngoingCard,
	toReaderHero,
} from './continue-reading';

describe('continue reading', () => {
	const formatIndex = (index: number) => String(index).replace('.', ',');

	const book = (data: Partial<BookSummary> = {}): BookSummary => ({
		id: 'b1',
		title: 'Lâmina Rubra',
		description: '',
		cover: null,
		totalChapters: 120,
		chaptersPerLanguage: [{ language: 'pt-BR', count: 120 }],
		updatedAt: '2026-01-01T00:00:00Z',
		...data,
	});
	const progress = (
		data: Partial<ReadingProgress> = {},
	): ReadingProgress => ({
		id: 'guest_c119',
		chapterId: 'c119',
		bookId: 'b1',
		userId: 'guest',
		pageIndex: 11,
		updatedAt: new Date('2026-01-01'),
		...data,
	});
	const chapter = (data: Partial<Chapter> = {}): Chapter => ({
		id: 'c119',
		title: 'Fumaça na província',
		originalUrl: '',
		bookId: 'b1',
		bookTitle: '',
		totalChapters: 120,
		contentType: 'IMAGE' as Chapter['contentType'],
		index: 119,
		languageCode: 'pt-BR',
		next: 'c120',
		pages: Array.from({ length: 19 }, (_, i) => ({
			index: String(i),
			path: '',
		})),
		...data,
	});

	describe('latestProgressByBook', () => {
		it('keeps the last chapter read of each book, latest book first', () => {
			const result = latestProgressByBook([
				progress({ chapterId: 'old', updatedAt: new Date(1) }),
				progress({
					bookId: 'b2',
					chapterId: 'x',
					updatedAt: new Date(2),
				}),
				progress({ chapterId: 'new', updatedAt: new Date(3) }),
			]);

			expect(result.map((entry) => entry.chapterId)).toEqual([
				'new',
				'x',
			]);
		});

		it('accepts dates that were stored as text', () => {
			const asText = (date: string) => date as unknown as Date;
			const result = latestProgressByBook([
				progress({ bookId: 'a', updatedAt: asText('2026-01-01') }),
				progress({ bookId: 'b', updatedAt: asText('2026-02-01') }),
			]);

			expect(result[0].bookId).toBe('b');
		});
	});

	describe('toReaderHero', () => {
		const hero = (
			parts: {
				book?: Partial<BookSummary>;
				progress?: Partial<ReadingProgress>;
				chapter?: Partial<Chapter>;
			} = {},
			readStates: { languageCode: string; read: boolean | null }[] = [],
		) =>
			toReaderHero(
				{
					book: book(parts.book),
					progress: progress(parts.progress),
					chapter: chapter(parts.chapter),
				},
				readStates,
				formatIndex,
			);

		it('tells the chapter and the page, counting pages from 1', () => {
			expect(hero().description).toBe(
				'Capítulo 119, Fumaça na província. Você parou na página 12 de 19.',
			);
			expect(hero().compactDescription).toBe(
				'Capítulo 119, página 12 de 19',
			);
		});

		it('does not repeat the number when it is part of the title', () => {
			expect(
				hero({ chapter: { title: 'Capítulo 119: O fim?' } })
					.description,
			).toBe('Capítulo 119, O fim? Você parou na página 12 de 19.');
			expect(hero({ chapter: { title: 'Cap. 119' } }).description).toBe(
				'Capítulo 119. Você parou na página 12 de 19.',
			);
		});

		it('counts the read chapters of the language being read', () => {
			const states = [
				{ languageCode: 'pt-BR', read: true },
				{ languageCode: 'pt-BR', read: false },
				{ languageCode: 'en-US', read: true },
			];

			expect(hero({}, states).progress).toEqual({
				label: '1 de 2 capítulos lidos',
				ratio: 0.5,
			});
		});

		it('does not claim that nothing was read when the API does not know', () => {
			const states = [{ languageCode: 'pt-BR', read: null }];

			expect(hero({}, states).progress?.label).toBe(
				'Capítulo 119 de 120',
			);
		});

		it('continues in the chapter where the reader stopped', () => {
			expect(hero().continueLink).toEqual(['/books', 'b1', 'c119']);
		});

		it('continues in the next chapter after the last page', () => {
			expect(hero({ progress: { pageIndex: 18 } }).continueLink).toEqual([
				'/books',
				'b1',
				'c120',
			]);
		});

		it('stays in the chapter when the next one could be in another language', () => {
			const chaptersPerLanguage = [
				{ language: 'pt-BR', count: 120 },
				{ language: 'en-US', count: 90 },
			];

			expect(
				hero({
					book: { chaptersPerLanguage },
					progress: { pageIndex: 18 },
				}).continueLink,
			).toEqual(['/books', 'b1', 'c119']);
		});

		it('still lets the reader continue without the chapter details', () => {
			const result = toReaderHero(
				{ book: book(), progress: progress() },
				[],
				formatIndex,
			);

			expect(result.continueLink).toEqual(['/books', 'b1', 'c119']);
			expect(result.description).toBeUndefined();
			expect(result.progress).toBeNull();
		});
	});

	describe('toOngoingCard', () => {
		const card = (
			data: Partial<Chapter>,
			bookData: Partial<BookSummary> = {},
		) =>
			toOngoingCard(
				{
					book: book(bookData),
					progress: progress(),
					chapter: chapter(data),
				},
				formatIndex,
			);

		it('shows the position among the chapters of the language being read', () => {
			const result = card(
				{ index: 10, languageCode: 'en-US' },
				{
					chaptersPerLanguage: [
						{ language: 'pt-BR', count: 120 },
						{ language: 'en-US', count: 40 },
					],
				},
			);

			expect(result.meta).toBe('Cap. 10 de 40');
			expect(result.progress).toBe(0.25);
		});

		it('leaves the total out when the numbering runs past it', () => {
			expect(card({ index: 130.5 }).meta).toBe('Cap. 130,5');
		});
	});
});
