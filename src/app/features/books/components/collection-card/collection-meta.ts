/** Line under the title of a collection: "12 livros · Pública". */
export function collectionMeta(bookCount: number, isPublic = false): string {
	const books =
		bookCount === 0
			? 'Nenhum livro'
			: bookCount === 1
				? '1 livro'
				: `${bookCount} livros`;
	return isPublic ? `${books} · Pública` : books;
}
