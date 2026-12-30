/** Lower case and without accents, so that "seguranca" finds "Segurança". */
export const normalizeText = (text: string): string =>
	text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
