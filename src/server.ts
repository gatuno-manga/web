import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_BASE_HREF } from '@angular/common';
import { CommonEngine, isMainModule } from '@angular/ssr/node';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import { parseAllowedHosts, validateRequestHost } from './allowed-hosts';
import { BOOKS_LAYOUT_COOKIE } from './app/core/tokens/books-layout-cookie.token';
import { compressedHashedFiles } from './compressed-files';
import bootstrap from './main.server';
import { cacheControlFor, looksLikeFile } from './static-files';
import { withThemeFromCookie } from './theme-cookie';

const serverDistFolder = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = resolve(serverDistFolder, '../browser');
const indexHtml = join(serverDistFolder, 'index.server.html');

const app = express();
const allowedHosts = parseAllowedHosts(process.env['ALLOWED_HOSTS']);
// CommonEngine prefers NG_ALLOWED_HOSTS over options.allowedHosts, which would
// bypass the validation in parseAllowedHosts, so ALLOWED_HOSTS stays authoritative.
delete process.env['NG_ALLOWED_HOSTS'];
const commonEngine = new CommonEngine({ allowedHosts });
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
		index: 'index.html',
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
	if (looksLikeFile(req.path)) {
		res.status(404).set('Cache-Control', 'no-cache').send('Not found');
		return;
	}

	const { protocol, originalUrl, baseUrl, headers } = req;
	const host = validateRequestHost(headers.host);
	if (!host) {
		res.status(400).send('Invalid Host header');
		return;
	}
	const requestUrl = `${protocol}://${host}${originalUrl}`;

	commonEngine
		.render({
			bootstrap,
			documentFilePath: indexHtml,
			url: requestUrl,
			publicPath: browserDistFolder,
			providers: [
				{ provide: APP_BASE_HREF, useValue: baseUrl },
				{
					provide: BOOKS_LAYOUT_COOKIE,
					useValue: req.cookies?.['books-layout'],
				},
			],
		})
		.then((html) => {
			const themedHtml = withThemeFromCookie(html, req.cookies?.theme);
			res.set('Cache-Control', 'no-cache').send(themedHtml);
		})
		.catch((err) => next(err));
});

/**
 * Start the server if this module is the main entry point.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url)) {
	const { PORT: serverPort } = process.env;
	const port = serverPort || 4000;
	app.listen(port, () => {
		console.log(
			`Node Express server listening on http://localhost:${port}`,
		);
	});
}

export default app;
