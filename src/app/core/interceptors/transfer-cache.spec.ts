import { HttpRequest } from '@angular/common/http';
import { apiOriginMap, isTransferable } from './transfer-cache';

describe('transfer-cache', () => {
	const GRAPHQL = 'http://api:3000/api/graphql';
	const post = (url: string, body: unknown) =>
		new HttpRequest('POST', url, body);

	describe('isTransferable', () => {
		it('should reuse GraphQL queries and every read', () => {
			for (const query of [
				'query GetBooks { books { data { id } } }',
				'\n\t\tquery GetHomeBooks($a: BookFilterInput) { books(filter: $a) { data { id } } }',
				'{ books { data { id } } }',
			]) {
				expect(isTransferable(post(GRAPHQL, { query })))
					.withContext(query)
					.toBeTrue();
			}
			expect(
				isTransferable(
					new HttpRequest('GET', 'http://api:3000/api/books'),
				),
			).toBeTrue();
		});

		it('should never reuse GraphQL operations that write', () => {
			for (const query of [
				'mutation Like($id: ID!) { likeBook(id: $id) { id } }',
				'query Read { me { id } } mutation Like { likeBook(id: 1) { id } }',
				'subscription OnBook { bookUpdated { id } }',
			]) {
				expect(isTransferable(post(GRAPHQL, { query })))
					.withContext(query)
					.toBeFalse();
			}
		});

		it('should never reuse other POSTs, such as the one that returns tokens', () => {
			const query = 'query GetBooks { books { data { id } } }';

			expect(
				isTransferable(post('http://api:3000/api/auth/refresh', null)),
			).toBeFalse();
			expect(
				isTransferable(
					post('http://api:3000/api/auth/signin', { query }),
				),
			).toBeFalse();
			expect(isTransferable(post(GRAPHQL, null))).toBeFalse();
			expect(isTransferable(post(GRAPHQL, [{ query }]))).toBeFalse();
		});
	});

	describe('apiOriginMap', () => {
		it('should translate the internal API address to the public one', () => {
			expect(
				apiOriginMap({
					apiURL: 'https://api.gatuno.test/api',
					apiURLServer: 'http://api:3000/api',
				}),
			).toEqual({ 'http://api:3000': 'https://api.gatuno.test' });
		});

		it('should map nothing when the public address is relative to the page', () => {
			expect(
				apiOriginMap({
					apiURL: '/api',
					apiURLServer: 'http://api:3000/api',
				}),
			).toEqual({});
		});
	});
});
