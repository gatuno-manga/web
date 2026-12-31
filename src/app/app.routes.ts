import { Routes } from '@angular/router';
import { networkGuard } from '@core/guards/network.guard';
import { permissionGuard } from '@features/authentication/guards/permission.guard';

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
			},
			{
				path: 'latest-reads',
				loadComponent: () =>
					import('./pages/latest-reads/latest-reads.component').then(
						(m) => m.LatestReadsComponent,
					),
			},
			{
				path: 'books',
				loadComponent: () =>
					import('./pages/books/books.component').then(
						(m) => m.BooksComponent,
					),
				data: { preload: true },
			},
			{
				path: 'library',
				loadComponent: () =>
					import('./pages/library/library.component').then(
						(m) => m.LibraryComponent,
					),
				data: { preload: true },
			},
			{
				path: 'books/:id',
				loadComponent: () =>
					import('./pages/book/book.component').then(
						(m) => m.BookComponent,
					),
				data: { preload: true },
			},
			{
				path: 'books/:id/:chapter',
				loadComponent: () =>
					import('./pages/chapters/chapters.component').then(
						(m) => m.ChaptersComponent,
					),
				data: { preload: true },
			},
			{
				path: 'users/:userId',
				loadComponent: () =>
					import('./pages/public-user/public-user.component').then(
						(m) => m.PublicUserComponent,
					),
			},
			{
				path: 'collection/:id',
				loadComponent: () =>
					import('./pages/collection/collection.component').then(
						(m) => m.CollectionComponent,
					),
			},
			{
				path: 'user',
				loadComponent: () =>
					import('./pages/user/outlet/outlet.component').then(
						(m) => m.OutletComponent,
					),
				loadChildren: () =>
					import('./pages/user/user.routes').then((m) => m.routes),
			},
			{
				path: 'dashboard',
				canActivate: [
					networkGuard,
					permissionGuard(['internal:books:dashboard:view']),
				],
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
