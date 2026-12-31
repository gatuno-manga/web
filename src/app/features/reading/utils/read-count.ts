import { ChapterReadState } from '@models/book.models';

export interface ReadCount {
	read: number;
	total: number;
}

/** Null when the API did not say what was read in that language. */
export function countReadChapters(
	readStates: ChapterReadState[],
	languageCode: string | undefined,
): ReadCount | null {
	const known = readStates.filter(
		(state) => state.languageCode === languageCode && state.read !== null,
	);
	if (known.length === 0) return null;

	return {
		read: known.filter((state) => state.read).length,
		total: known.length,
	};
}
