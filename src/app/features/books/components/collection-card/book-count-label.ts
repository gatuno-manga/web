export function bookCountLabel(count: number): string {
	if (count === 0) return 'Nenhum livro';
	return count === 1 ? '1 livro' : `${count} livros`;
}
