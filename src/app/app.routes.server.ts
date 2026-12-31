import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
	// Depend on the session and on data that only the browser has.
	{ path: 'library', renderMode: RenderMode.Client },
	{ path: 'books/:id/:chapter', renderMode: RenderMode.Client },
	{ path: 'user/**', renderMode: RenderMode.Client },
	{ path: 'dashboard/**', renderMode: RenderMode.Client },
	// The only pages that ask nothing from the API, so a build cannot freeze their data.
	{ path: 'auth/login', renderMode: RenderMode.Prerender },
	{ path: 'auth/register', renderMode: RenderMode.Prerender },
	{ path: '', renderMode: RenderMode.Server },
	{ path: 'home', renderMode: RenderMode.Server },
	{ path: 'latest-reads', renderMode: RenderMode.Server },
	{ path: 'books', renderMode: RenderMode.Server },
	{ path: 'books/:id', renderMode: RenderMode.Server },
	{ path: 'users/:userId', renderMode: RenderMode.Server },
	{ path: 'collection/:id', renderMode: RenderMode.Server },
	{ path: 'auth', renderMode: RenderMode.Server },
	{ path: '**', renderMode: RenderMode.Server, status: 404 },
];
