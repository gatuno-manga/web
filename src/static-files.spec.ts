import {
	cacheControlFor,
	isContentHashed,
	looksLikeFile,
} from './static-files';

describe('static-files', () => {
	const ONE_YEAR = 'public, max-age=31536000, immutable';

	it('should cache forever only what the build named after its content', () => {
		for (const path of [
			'/main-ZUWBJWFO.js',
			'/chunk-P_-88ibZ.js',
			'/chunk--GEvas77.js',
			'/book.component-BwD_7qSS.js',
			'/styles-G4STMS22.css',
			'/media/inter-Ab12Cd34.woff2',
		]) {
			expect(isContentHashed(path)).withContext(path).toBeTrue();
			expect(cacheControlFor(path)).withContext(path).toBe(ONE_YEAR);
		}
	});

	it('should revalidate the files that decide which version runs', () => {
		for (const path of [
			'/ngsw.json',
			'/ngsw-worker.js',
			'/custom-sw.js',
			'/safety-worker.js',
			'/worker-basic.min.js',
			'/index.html',
			'/index.csr.html',
			'/manifest.webmanifest',
		]) {
			expect(cacheControlFor(path)).withContext(path).toBe('no-cache');
		}
	});

	it('should let unhashed assets expire so a replaced file reaches users', () => {
		expect(cacheControlFor('/assets/icons/logo.svg')).toBe(
			'public, max-age=86400',
		);
		expect(cacheControlFor('/icons/icon-192x192.png')).toBe(
			'public, max-age=86400',
		);
	});

	it('should tell missing files apart from application routes', () => {
		expect(looksLikeFile('/assets/missing.png')).toBeTrue();
		expect(looksLikeFile('/chunk-OLDHASH1.js')).toBeTrue();
		expect(looksLikeFile('/robots.txt')).toBeTrue();

		expect(looksLikeFile('/')).toBeFalse();
		expect(looksLikeFile('/books')).toBeFalse();
		expect(
			looksLikeFile('/books/0b8f1c1e-9a53-4c0c-8d7a-2f9f0c1f7a11/ch-1'),
		).toBeFalse();
	});
});
