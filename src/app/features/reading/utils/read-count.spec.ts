import { countReadChapters } from './read-count';

describe('countReadChapters', () => {
	it('counts only the chapters in the language being read', () => {
		const count = countReadChapters(
			[
				{ languageCode: 'pt-BR', read: true },
				{ languageCode: 'pt-BR', read: false },
				{ languageCode: 'en', read: true },
			],
			'pt-BR',
		);

		expect(count).toEqual({ read: 1, total: 2 });
	});

	it('is unknown for anonymous readers, instead of zero', () => {
		expect(
			countReadChapters([{ languageCode: 'pt-BR', read: null }], 'pt-BR'),
		).toBeNull();
	});
});
