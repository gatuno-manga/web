const SUPPORTED_THEMES = ['light', 'dark', 'true-dark', 'dracula', 'slate'];

/**
 * Sem tema conhecido no cookie, o HTML sai sem o atributo e o CSS segue a
 * preferência do sistema. A lista também impede que o cookie injete HTML.
 */
export function withThemeFromCookie(html: string, cookie: unknown): string {
	const theme = SUPPORTED_THEMES.find((name) => name === cookie);
	if (!theme) return html;

	// Sem fechar a tag: o CSS crítico do build acrescenta atributos ao <html>.
	return html.replace('<html ', `<html data-theme="${theme}" `);
}
