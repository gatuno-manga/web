import { BookCardData } from '@features/books/components/book-card/book-card.component';
import { BookSummary } from '@models/book.models';

export interface HeroAction {
	label: string;
	link: string[];
}

export interface HeroProgress {
	label: string;
	/** From 0 to 1. */
	ratio: number;
}

export interface ShelfCard {
	book: BookCardData;
	meta: string | null;
	progress?: number | null;
}

export interface Shelf {
	title: string;
	/** Order of the /books page that lists the rest of the shelf. */
	orderBy?: 'updatedAt' | 'createdAt';
	cards: ShelfCard[];
}

export interface ReaderHero {
	book: BookSummary;
	description?: string;
	compactDescription?: string;
	progress: HeroProgress | null;
	continueLink: string[];
}

export interface ReadingHistory {
	hero: ReaderHero;
	ongoing: ShelfCard[];
}
