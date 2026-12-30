/**
 * Página em que o capítulo deve abrir. Um capítulo já lido até o fim recomeça;
 * sem total conhecido (texto e PDF não trazem páginas) vale a posição salva.
 */
export function resolveResumePageIndex(
	savedPageIndex: number,
	totalPages: number,
): number {
	const finished = totalPages > 0 && savedPageIndex >= totalPages - 1;
	return finished ? 0 : savedPageIndex;
}
