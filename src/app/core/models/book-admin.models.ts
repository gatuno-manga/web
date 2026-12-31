export interface BookTitleCheckResult {
	conflict: boolean;
	existingBook?: { id: string; title: string };
	conflictingBooks?: { id: string; title: string }[];
}
