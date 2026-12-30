import { TestBed } from '@angular/core/testing';
import { ThemeSetupModalComponent } from '@ui/organisms/theme-setup-modal/theme-setup-modal.component';
import { withThemeFromCookie } from './theme-cookie';

describe('withThemeFromCookie', () => {
	const page =
		'<!DOCTYPE html><html lang="pt-BR" data-beasties-container><head></head></html>';

	it('should render every theme the user can choose', () => {
		const { themes } = TestBed.createComponent(
			ThemeSetupModalComponent,
		).componentInstance;

		for (const { id } of themes) {
			expect(withThemeFromCookie(page, id)).toContain(
				`<html data-theme="${id}" lang="pt-BR" data-beasties-container>`,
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
