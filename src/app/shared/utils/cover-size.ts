import { CoverVariant } from '@models/book.models';

/** The lightest file that fills `width` pixels, or `cover` when none does. */
export function coverForWidth(
	cover: string,
	variants: CoverVariant[] | undefined,
	width: number,
): string {
	const large = (variants ?? []).filter((variant) => variant.width >= width);
	return large.sort((a, b) => a.width - b.width)[0]?.url ?? cover;
}
