export type ReadingTheme = 'default' | 'sepia' | 'cream' | 'high-contrast';

export interface ReaderSettings {
	grayScale: boolean;
	asidePosition: 'left' | 'right';
	progressBarPosition?: 'top' | 'bottom';
	showPageNumbers: boolean;
	brightness?: number;
	contrast?: number;
	invert?: number;
	nightMode?: boolean;
	decimalSeparator?: string;

	// Text Reader Settings
	fontSize?: number;
	fontFamily?: string;
	lineHeight?: number;
	letterSpacing?: number;
	/** Pixels, like `letterSpacing`. */
	wordSpacing?: number;
	/** Column width, in average letters. */
	maxLineWidth?: number;
	textAlign?: 'left' | 'center' | 'right' | 'justify';
	readingTheme?: ReadingTheme;
	dyslexiaMode?: boolean;
	/** What the dyslexia mode replaced, given back when it is turned off. */
	beforeDyslexiaMode?: Partial<ReaderSettings>;
	readingRuler?: boolean;
	reduceMotion?: boolean;

	// Browser API Settings
	keepAwake?: boolean;
	privacyBlurOnHide?: boolean;
	privacyBlurOnIdle?: boolean;
	idleTimeoutSeconds?: number;
}

export interface BookListSettings {
	listMode: 'pagination' | 'infinite-scroll';
	limit: number;
}

export const DEFAULT_BOOK_LIST_SETTINGS: BookListSettings = {
	listMode: 'pagination',
	limit: 20,
};

export const DEFAULT_SETTINGS: ReaderSettings = {
	grayScale: false,
	asidePosition: 'left',
	progressBarPosition: 'bottom',
	showPageNumbers: false,
	brightness: 100,
	contrast: 100,
	invert: 0,
	nightMode: false,
	decimalSeparator: ',',
	fontSize: 18,
	fontFamily: "'Literata', serif",
	lineHeight: 1.8,
	letterSpacing: 0,
	wordSpacing: 0,
	maxLineWidth: 65,
	textAlign: 'left',
	readingTheme: 'default',
	dyslexiaMode: false,
	readingRuler: false,
	reduceMotion: false,
	keepAwake: false,
	privacyBlurOnHide: false,
	privacyBlurOnIdle: false,
	idleTimeoutSeconds: 60,
};
