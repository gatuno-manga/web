import { THEMES } from '@core/services/theme/theme.service';
import { withThemeFromCookie } from './theme-cookie';

describe('withThemeFromCookie', () => {
	const page =
		'<!DOCTYPE html><html lang="pt-BR" data-beasties-container><head></head></html>';

	it('should render every theme the user can choose', () => {
		for (const { value } of THEMES) {
			expect(withThemeFromCookie(page, value)).toContain(
				`<html data-theme="${value}" lang="pt-BR" data-beasties-container>`,
			);
		}
	});

	it('should never let anything else reach the HTML', () => {
		const untrusted = [
			undefined,
			'',
			'DARK',
			'dark"><script>alert(1)</script>',
			['dark'],
			{ toString: () => 'dark' },
		];

		for (const cookie of untrusted) {
			expect(withThemeFromCookie(page, cookie)).toBe(page);
		}
	});
});
