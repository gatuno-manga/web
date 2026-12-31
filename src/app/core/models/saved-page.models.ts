import { BookBasic, Chapter, Page } from './book.models';

export interface CreateSavedPageDto {
	pageId: number;
	chapterId: string;
	bookId: string;
	comment?: string;
	isPublic?: boolean;
}

export interface SavedPage {
	id: string;
	page: Page;
	chapter: Chapter;
	book: BookBasic;
	comment?: string;
	isPublic?: boolean;
	createdAt: Date;
}
