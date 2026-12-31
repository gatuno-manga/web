import { Routes } from '@angular/router';
import { permissionGuard } from '@features/authentication/guards/permission.guard';
import { HomeComponent } from './home/home.component';
import { MonitoringComponent } from './monitoring/monitoring.component';
import { DashboardOutletComponent } from './outlet/outlet.component';
import { TagsComponent } from './tags/tags.component';

export const dashboardRoutes: Routes = [
	{
		path: '',
		component: DashboardOutletComponent,
		children: [
			{
				path: '',
				pathMatch: 'full',
				redirectTo: 'home',
			},
			{
				path: 'home',
				component: HomeComponent,
			},
			{
				path: 'tags',
				component: TagsComponent,
			},
			{
				path: 'monitoring',
				component: MonitoringComponent,
			},
			{
				path: 'sensitive-content',
				loadComponent: () =>
					import(
						'./sensitive-content/sensitive-content.component'
					).then((m) => m.SensitiveContentComponent),
			},
			{
				path: 'websites',
				canActivate: [permissionGuard(['internal:websites:manage'])],
				loadComponent: () =>
					import('./websites/websites.component').then(
						(m) => m.WebsitesComponent,
					),
			},
		],
	},
];
