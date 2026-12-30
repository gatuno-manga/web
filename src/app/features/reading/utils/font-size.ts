export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 40;

export function steppedFontSize(size: number, delta: number): number {
	return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size + delta));
}
