export interface PublicUserProfile {
	id: string;
	userName: string;
	name: string | null;
	profileImageUrl: string;
	profileBannerUrl: string;
	createdAt: string;
}

export interface PublicUserCollection {
	id: string;
	title: string;
	description: string | null;
	/** Cover chosen for the collection, if any. */
	coverUrl: string | null;
	/** Ids only: the API sends neither their titles nor their covers. */
	books: string[];
	createdAt: string;
	updatedAt: string;
}

export interface PublicUserSavedPage {
	id: string;
	page?: { index: number; path: string };
	chapter?: { id: string; index: number | string };
	/** Missing when the book was deleted after the page was saved. */
	book?: { id: string; title: string } | null;
	comment?: string | null;
	createdAt: string;
}
