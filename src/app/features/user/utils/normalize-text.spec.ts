import { normalizeText } from './normalize-text';

describe('normalizeText', () => {
	it('ignores accents and case', () => {
		expect(normalizeText('SeguranÇa e Notificações')).toBe(
			'seguranca e notificacoes',
		);
	});
});
