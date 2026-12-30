import { DEFAULT_SETTINGS, ReaderSettings } from '@models/settings.models';

export const LEXEND_FONT = "'Lexend', sans-serif";

const DYSLEXIA_PRESET = {
	fontFamily: LEXEND_FONT,
	fontSize: 20,
	textAlign: 'left',
	letterSpacing: 1,
	wordSpacing: 3.2,
	lineHeight: 1.8,
	maxLineWidth: 60,
	readingTheme: 'cream',
	readingRuler: true,
} satisfies Partial<ReaderSettings>;

/**
 * Settings to save when the dyslexia mode is switched: turning it on keeps the
 * reader's own values, turning it off gives them back.
 */
export function toggledDyslexiaMode(
	settings: ReaderSettings,
): Partial<ReaderSettings> {
	const presetKeys = Object.keys(
		DYSLEXIA_PRESET,
	) as (keyof typeof DYSLEXIA_PRESET)[];
	const pick = (source: ReaderSettings): Partial<ReaderSettings> =>
		Object.fromEntries(presetKeys.map((key) => [key, source[key]]));

	if (settings.dyslexiaMode) {
		return {
			...pick(DEFAULT_SETTINGS),
			...settings.beforeDyslexiaMode,
			dyslexiaMode: false,
			beforeDyslexiaMode: undefined,
		};
	}
	return {
		...DYSLEXIA_PRESET,
		dyslexiaMode: true,
		beforeDyslexiaMode: pick(settings),
	};
}
