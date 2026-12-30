const HASHED_FILE =
	/^\/(?:[^/]+-[\w-]{8}\.(?:js|css)|media\/[^/]+-[\w-]{8}\.\w+)$/;

/** Whether the build put a content hash in the name, so its bytes never change. */
export function isContentHashed(path: string): boolean {
	return HASHED_FILE.test(path);
}

/**
 * Cache policy for a file of the browser build.
 *
 * Root files without a hash (`ngsw.json`, `custom-sw.js`, `index*.html`) decide
 * which version of the app runs, so they always revalidate.
 */
export function cacheControlFor(path: string): string {
	if (isContentHashed(path)) return 'public, max-age=31536000, immutable';
	if (/^\/(?:assets|icons)\//.test(path)) return 'public, max-age=86400';
	return 'no-cache';
}

/** Routes never contain a file extension; the service worker relies on the same rule. */
export function looksLikeFile(path: string): boolean {
	return /\.[^/]+$/.test(path);
}
