import { Routes } from '@angular/router';
import { RenderMode } from '@angular/ssr';
import { networkGuard } from '@core/guards/network.guard';
import { permissionGuard } from '@features/authentication/guards/permission.guard';

/**
 * Helpers para configuração de SSR e Cache
 * Melhora a legibilidade e facilita a manutenção dos tempos de cache.
 */
const PRE_RENDER_CONFIG = (key: string) => ({
	ssr: {
		renderMode: RenderMode.Prerender,
		cache: {
			key,
			ttl: 60 * 60 * 24, // 24 horas
		},
	},
});

const SERVER_RENDER_CONFIG = (key: string) => ({
	ssr: {
		renderMode: RenderMode.Server,
		cache: {
			key,
			ttl: 60 * 60, // 1 hora
		},
	},
});

export const routes: Routes = [
	{
		path: 'auth',
		loadComponent: () =>
			import('./pages/auth/outlet/outlet.component').then(
				(m) => m.OutletComponent,
			),
		loadChildren: () =>
			import('./pages/auth/auth.routes').then((m) => m.authRoutes),
	},
	{
		path: '',
		loadComponent: () =>
			import(
				'./pages/outlet/default-outlet/default-outlet.component'
			).then((m) => m.DefaultOutletComponent),
		children: [
			{
				path: '',
				redirectTo: 'home',
				pathMatch: 'full',
			},
			{
				path: 'home',
				loadComponent: () =>
					import('./pages/home/home.component').then(
						(m) => m.HomeComponent,
					),
				data: PRE_RENDER_CONFIG('home'),
			},
			{
				path: 'latest-reads',
				loadComponent: () =>
					import('./pages/latest-reads/latest-reads.component').then(
						(m) => m.LatestReadsComponent,
					),
				data: PRE_RENDER_CONFIG('latest-reads'),
			},
			{
				path: 'books',
				loadComponent: () =>
					import('./pages/books/books.component').then(
						(m) => m.BooksComponent,
					),
				data: { ...SERVER_RENDER_CONFIG('books-list'), preload: true },
			},
			{
				path: 'library',
				loadComponent: () =>
					import('./pages/library/library.component').then(
						(m) => m.LibraryComponent,
					),
				data: {
					ssr: { renderMode: RenderMode.Client },
					preload: true,
				},
			},
			{
				path: 'books/:id',
				loadComponent: () =>
					import('./pages/book/book.component').then(
						(m) => m.BookComponent,
					),
				data: { ...SERVER_RENDER_CONFIG('book'), preload: true },
			},
			{
				path: 'books/:id/:chapter',
				loadComponent: () =>
					import('./pages/chapters/chapters.component').then(
						(m) => m.ChaptersComponent,
					),
				// Client-side only: requires user auth/state and images may be on external servers
				data: {
					ssr: { renderMode: RenderMode.Client },
					preload: true,
				},
			},
			{
				path: 'users/:userId',
				loadComponent: () =>
					import('./pages/public-user/public-user.component').then(
						(m) => m.PublicUserComponent,
					),
				data: SERVER_RENDER_CONFIG('public-user'),
			},
			{
				path: 'collection/:id',
				loadComponent: () =>
					import('./pages/collection/collection.component').then(
						(m) => m.CollectionComponent,
					),
				data: SERVER_RENDER_CONFIG('collection'),
			},
			{
				path: 'user',
				loadComponent: () =>
					import('./pages/user/outlet/outlet.component').then(
						(m) => m.OutletComponent,
					),
				data: { ssr: { renderMode: RenderMode.Client } },
				loadChildren: () =>
					import('./pages/user/user.routes').then((m) => m.routes),
			},
			{
				path: 'dashboard',
				canActivate: [
					networkGuard,
					permissionGuard(['internal:books:dashboard:view']),
				],
				data: { ssr: { renderMode: RenderMode.Client } },
				loadChildren: () =>
					import('./pages/dashboard/dashboard.routes').then(
						(m) => m.dashboardRoutes,
					),
			},
			{
				path: '**',
				loadComponent: () =>
					import('./pages/not-found/not-found.component').then(
						(m) => m.NotFoundComponent,
					),
			},
		],
	},
];
