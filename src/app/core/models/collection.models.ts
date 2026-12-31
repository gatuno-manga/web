import { BookList } from './book.models';

export interface Collection {
	id: string;
	title: string;
	description?: string;
	isPublic: boolean;
	ownerId: string;
	books?: BookList[];
	collaboratorsCount?: number;
	bookCount?: number;
	booksCount?: number;
	_count?: {
		books?: number;
		collaborators?: number;
	};
	createdAt: string;
	updatedAt: string;
}

export interface CreateCollectionDto {
	id?: string;
	title: string;
	description?: string | null;
	isPublic?: boolean;
}

export type UpdateCollectionDto = Partial<
	Pick<CreateCollectionDto, 'title' | 'description' | 'isPublic'>
>;

/** What the pages need to draw a collection. The books come apart, by their ids. */
export interface CollectionSummary {
	id: string;
	title: string;
	description?: string | null;
	bookIds: string[];
	/** The cover chosen for the collection or the ones of its first books. */
	covers: string[];
	/** Of the first cover, for the backdrop. */
	blurHash?: string;
	dominantColor?: string;
}

export interface LibraryCollection extends CollectionSummary {
	isPublic: boolean;
	ownerId?: string;
	/** The favorites are listed as a collection, but cannot be changed as one. */
	isFavorites?: boolean;
}

export interface PublicCollection {
	id: string;
	title: string;
	description?: string | null;
	coverUrl?: string | null;
	bookIds: string[];
	ownerName?: string;
}

export interface ShareCollectionDto {
	collaboratorId: string;
}

export interface AddBookToCollectionDto {
	bookId: string;
}
