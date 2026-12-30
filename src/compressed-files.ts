import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { RequestHandler } from 'express';
import { cacheControlFor, isContentHashed } from './static-files';

type Encoding = 'br' | 'gzip';

const compressors: Record<Encoding, (file: Buffer) => Promise<Buffer>> = {
	br: (file) =>
		promisify(brotliCompress)(file, {
			params: {
				[constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
				[constants.BROTLI_PARAM_SIZE_HINT]: file.length,
			},
		}),
	gzip: (file) =>
		promisify(gzip)(file, { level: constants.Z_BEST_COMPRESSION }),
};

/**
 * Serves content-hashed scripts and styles compressed once, at maximum quality.
 *
 * The first request for a file falls through to the next handler and queues the
 * compression, so nobody waits for it. The queue runs one file at a time because
 * zlib shares the thread pool that SSR needs for file and DNS access.
 */
export function compressedHashedFiles(root: string): RequestHandler {
	const ready = new Map<string, Buffer>();
	const queued = new Set<string>();
	let queue: Promise<void> = Promise.resolve();

	const enqueue = (key: string, path: string, encoding: Encoding) => {
		if (queued.has(key)) return;
		queued.add(key);
		queue = queue
			.then(() => readFile(join(root, path)))
			.then((file) => compressors[encoding](file))
			.then((body) => void ready.set(key, body))
			.catch(() => {})
			.finally(() => queued.delete(key));
	};

	return (req, res, next) => {
		const path = req.path;
		const encoding = (['br', 'gzip'] as const).find((candidate) =>
			req.acceptsEncodings(candidate),
		);
		if (
			!encoding ||
			!isContentHashed(path) ||
			!['.js', '.css'].includes(extname(path))
		) {
			next();
			return;
		}

		const key = `${encoding}:${path}`;
		const body = ready.get(key);
		if (!body) {
			enqueue(key, path, encoding);
			next();
			return;
		}

		res.vary('Accept-Encoding');
		res.set('Content-Encoding', encoding);
		res.set('Cache-Control', cacheControlFor(path));
		res.type(extname(path)).send(body);
	};
}
