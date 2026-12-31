import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	provideRouter,
	Router,
	withNavigationErrorHandler,
} from '@angular/router';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { WINDOW } from '@core/tokens/window.token';
import type { Mock } from 'vitest';
import { reloadOnStaleChunk } from './stale-chunk.handler';

@Component({ template: '' })
class PageComponent {}

describe('reloadOnStaleChunk', () => {
	const isOnline = signal(true);
	let assign: Mock;
	let router: Router;
	let failure: Error;

	beforeEach(() => {
		isOnline.set(true);
		assign = vi.fn().mockName('location.assign');
		failure = new TypeError(
			'Failed to fetch dynamically imported module: http://localhost/chunk-OLD.js',
		);
		TestBed.configureTestingModule({
			providers: [
				provideRouter(
					[
						{ path: 'home', component: PageComponent },
						{
							path: 'dashboard',
							loadComponent: () => Promise.reject(failure),
						},
					],
					withNavigationErrorHandler(reloadOnStaleChunk),
				),
				{ provide: WINDOW, useValue: { location: { assign } } },
				{ provide: NetworkStatusService, useValue: { isOnline } },
			],
		});
		router = TestBed.inject(Router);
	});

	const openDashboard = () =>
		router.navigateByUrl('/dashboard?tab=1').catch(() => {});

	it('should reload into the requested route when a deploy removed its chunk', async () => {
		await router.navigateByUrl('/home');
		await openDashboard();

		expect(assign).toHaveBeenCalledTimes(1);

		expect(assign).toHaveBeenCalledWith('/dashboard?tab=1');
	});

	it('should not loop when the page that was just loaded fails', async () => {
		await openDashboard();

		expect(assign).not.toHaveBeenCalled();
	});

	it('should keep the current page when the failure is a lack of network', async () => {
		await router.navigateByUrl('/home');
		isOnline.set(false);
		await openDashboard();

		expect(assign).not.toHaveBeenCalled();
	});

	it('should leave application errors alone', async () => {
		failure = new Error('Cannot read properties of undefined');
		await router.navigateByUrl('/home');
		await openDashboard();

		expect(assign).not.toHaveBeenCalled();
	});
});
