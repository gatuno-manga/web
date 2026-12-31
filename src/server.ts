import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	AngularNodeAppEngine,
	createNodeRequestHandler,
	isMainModule,
} from '@angular/ssr/node';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import {
	isHostAllowed,
	isPathTarget,
	parseAllowedHosts,
	validateRequestHost,
} from './allowed-hosts';
import type { SsrRequestContext } from './app/app.config.server';
import { compressedHashedFiles } from './compressed-files';
import { cacheControlFor, looksLikeFile } from './static-files';
import { withThemeFromCookie } from './theme-cookie';

const serverDistFolder = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = resolve(serverDistFolder, '../browser');

const app = express();
const isEntryPoint = isMainModule(import.meta.url);
// The build and `ng serve` import this file to render pages, without ALLOWED_HOSTS.
const allowedHosts = isEntryPoint
	? parseAllowedHosts(process.env['ALLOWED_HOSTS'])
	: undefined;
const angularApp = new AngularNodeAppEngine({
	allowedHosts,
	trustProxyHeaders: false,
});
app.use(compression());
app.use(cookieParser());

/**
 * Example Express Rest API endpoints can be defined here.
 * Uncomment and define endpoints as necessary.
 *
 * Example:
 * ```ts
 * app.get('/api/{*splat}', (req, res) => {
 *   // Handle API request
 * });
 * ```
 */

/**
 * Serve static files from /browser
 */
app.get(
	'/{*splat}',
	compressedHashedFiles(browserDistFolder),
	express.static(browserDistFolder, {
		cacheControl: false,
		index: false,
		redirect: false,
		setHeaders: (res, filePath) => {
			const path = `/${relative(browserDistFolder, filePath)}`;
			res.setHeader('Cache-Control', cacheControlFor(path));
		},
	}),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.get('/api/{*splat}', (_req, res) => {
	res.status(404).send('API endpoint not handled by frontend server');
});

app.get('/{*splat}', (req, res, next) => {
	if (!isPathTarget(req.originalUrl)) {
		res.status(400).send('Invalid request target');
		return;
	}

	if (looksLikeFile(req.path)) {
		res.status(404).set('Cache-Control', 'no-cache').send('Not found');
		return;
	}

	const host = validateRequestHost(req.headers.host);
	// The engine also rejects a host that is not allowed, but logs an error for each request.
	if (!host || (allowedHosts && !isHostAllowed(host, allowedHosts))) {
		res.status(400).send('Invalid Host header');
		return;
	}

	// The engine ignores these headers, but logs a warning for each one the proxy sends.
	for (const name of Object.keys(req.headers)) {
		if (name === 'forwarded' || name.startsWith('x-forwarded-')) {
			delete req.headers[name];
		}
	}

	const context: SsrRequestContext = { cookies: req.cookies };
	angularApp
		.handle(req, context)
		.then(async (response) => {
			// The wildcard matches any address, so this is a page that failed to load.
			if (!response) {
				throw new Error(`Failed to render ${req.path}`);
			}
			const html = await response.text();
			// The engine's ETag identifies the page before the theme is applied.
			response.headers.delete('ETag');
			res.status(response.status)
				.set(Object.fromEntries(response.headers))
				// The cookies of the visitor decide the theme and the books shown.
				.set('Cache-Control', 'private, no-cache')
				.send(withThemeFromCookie(html, req.cookies?.theme));
		})
		.catch((err) => {
			const visitorLeft = err?.name === 'AbortError';
			if (!visitorLeft) next(err);
		});
});

/**
 * Start the server if this module is the main entry point.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isEntryPoint) {
	const { PORT: serverPort } = process.env;
	const port = serverPort || 4000;
	app.listen(port, () => {
		console.log(
			`Node Express server listening on http://localhost:${port}`,
		);
	});
}

export const reqHandler = createNodeRequestHandler(app);
