import { Component, PendingTasks } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	provideRouter,
	RouterPreloader,
	Routes,
	withPreloading,
} from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { SelectivePreloadingStrategy } from './selective-preloading.strategy';

@Component({ template: '' })
class PageComponent {}

describe('SelectivePreloadingStrategy', () => {
	it('should download only the marked routes ahead of time', async () => {
		const loaded: string[] = [];
		const page = (name: string) => () => {
			loaded.push(name);
			return Promise.resolve(PageComponent);
		};
		const routes: Routes = [
			{
				path: '',
				children: [
					{
						path: 'reader',
						loadComponent: page('reader'),
						data: { preload: true },
					},
					{ path: 'dashboard', loadComponent: page('dashboard') },
				],
			},
		];
		TestBed.configureTestingModule({
			providers: [
				provideRouter(
					routes,
					withPreloading(SelectivePreloadingStrategy),
				),
			],
		});

		await firstValueFrom(TestBed.inject(RouterPreloader).preload(), {
			defaultValue: undefined,
		});

		expect(loaded).toEqual(['reader']);
	});

	it('should wait until the open page has loaded', async () => {
		const strategy = TestBed.inject(SelectivePreloadingStrategy);
		const pageLoaded = TestBed.inject(PendingTasks).add();
		const load = jasmine.createSpy('load').and.returnValue(of(null));

		const preloaded = firstValueFrom(
			strategy.preload({ data: { preload: true } }, load),
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(load).not.toHaveBeenCalled();

		pageLoaded();
		await preloaded;
		expect(load).toHaveBeenCalledTimes(1);
	});
});
