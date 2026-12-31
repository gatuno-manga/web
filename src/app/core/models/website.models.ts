/** The fields of a scraped website that the dashboard edits. */
export interface WebsitePayload {
	url: string;
	isActive: boolean;
	selector: string;
	chapterExtractScript: string | null;
	newBookExtractScript: string | null;
	bookInfoExtractScript: string | null;
	preScript: string | null;
	posScript: string | null;
	headers: Record<string, string> | null;
	proxyUrl: string | null;
	useFlareSolverr: boolean;
}

export interface Website extends WebsitePayload {
	id: string;
}

export type ScriptTestContext = 'NEW_BOOK' | 'UPDATE_BOOK' | 'PAGES';

export interface ScriptTestPayload {
	targetUrl: string;
	script: string;
	context: ScriptTestContext;
	headers?: Record<string, string>;
	useFlareSolverr: boolean;
}

export interface ScriptTestResult {
	isValid: boolean;
	errors?: string[];
	result: unknown;
}
