import { resolveResumePageIndex } from './resume-position';

describe('resolveResumePageIndex', () => {
	it('deve manter a posição salva quando o total de páginas é desconhecido', () => {
		expect(resolveResumePageIndex(4, 0)).toBe(4);
	});

	it('deve manter a página salva de um capítulo não terminado', () => {
		expect(resolveResumePageIndex(4, 10)).toBe(4);
	});

	it('deve recomeçar um capítulo lido até a última página', () => {
		expect(resolveResumePageIndex(9, 10)).toBe(0);
	});
});
