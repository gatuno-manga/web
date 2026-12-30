const WORDS_PER_MINUTE = 200;

/** Words of a chapter, without the HTML or Markdown marks. */
export function countWords(content: string): number {
	const plainText = content
		.replace(/<[^>]*>/g, ' ')
		.replace(/[#*_~`]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	return plainText.split(' ').filter((word) => word.length > 0).length;
}

export function readingMinutes(words: number): number {
	return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}
