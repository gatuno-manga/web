import { HTTP_TRANSFER_CACHE_ORIGIN_MAP } from '@angular/common/http';
import {
	ApplicationConfig,
	inject,
	mergeApplicationConfig,
	REQUEST_CONTEXT,
} from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { apiOriginMap } from '@core/interceptors/transfer-cache';
import { BOOKS_LAYOUT_COOKIE } from '@core/tokens/books-layout-cookie.token';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import {
	SENSITIVE_CONTENT_COOKIE,
	SENSITIVE_CONTENT_COOKIE_NAME,
} from '@core/tokens/sensitive-content-cookie.token';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

/** What `server.ts` hands to each render; null when the build reads the routes. */
export interface SsrRequestContext {
	cookies: Record<string, string | undefined>;
}

function requestCookie(name: string): string | undefined {
	const context = inject(REQUEST_CONTEXT) as SsrRequestContext | null;
	return context?.cookies[name];
}

const serverConfig: ApplicationConfig = {
	providers: [
		provideServerRendering(withRoutes(serverRoutes)),
		{
			provide: HTTP_TRANSFER_CACHE_ORIGIN_MAP,
			useFactory: () => apiOriginMap(inject(ENVIRONMENT)),
		},
		{
			provide: BOOKS_LAYOUT_COOKIE,
			useFactory: () => requestCookie('books-layout'),
		},
		{
			provide: SENSITIVE_CONTENT_COOKIE,
			useFactory: () => requestCookie(SENSITIVE_CONTENT_COOKIE_NAME),
		},
	],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
