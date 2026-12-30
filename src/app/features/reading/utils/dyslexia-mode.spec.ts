import { DEFAULT_SETTINGS } from '@models/settings.models';
import { toggledDyslexiaMode } from './dyslexia-mode';

describe('toggledDyslexiaMode', () => {
	it('should give back what the reader had chosen when it is turned off', () => {
		const own = {
			...DEFAULT_SETTINGS,
			fontSize: 23,
			readingTheme: 'sepia' as const,
			readingRuler: false,
		};
		const on = { ...own, ...toggledDyslexiaMode(own) };
		expect(on.dyslexiaMode).toBeTrue();
		expect(on.fontFamily).toContain('Lexend');
		expect(on.readingRuler).toBeTrue();

		const off = { ...on, ...toggledDyslexiaMode(on) };
		expect(off.dyslexiaMode).toBeFalse();
		expect(off.fontSize).toBe(23);
		expect(off.readingTheme).toBe('sepia');
		expect(off.readingRuler).toBeFalse();
	});
});
