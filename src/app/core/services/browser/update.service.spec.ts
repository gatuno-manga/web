import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
	SwUpdate,
	UnrecoverableStateEvent,
	VersionEvent,
} from '@angular/service-worker';
import { NotificationService } from '@core/services/notification/notification.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { WINDOW } from '@core/tokens/window.token';
import { filter, firstValueFrom, Subject } from 'rxjs';
import type { Mock } from 'vitest';
import { FullscreenService } from './fullscreen.service';
import { OngoingWorkService } from './ongoing-work.service';
import { UpdateService } from './update.service';

@Component({ template: '' })
class PageComponent {}

const MINUTE = 60 * 1000;
const VERSION_READY: VersionEvent = {
	type: 'VERSION_READY',
	currentVersion: { hash: 'old' },
	latestVersion: { hash: 'new' },
};

describe('UpdateService', () => {
	const isOnline = signal(true);
	const isFullscreen = signal(false);
	let versionUpdates: Subject<VersionEvent>;
	let unrecoverable: Subject<UnrecoverableStateEvent>;
	let checkForUpdate: Mock;
	let assign: Mock;
	let replace: Mock;
	let router: Router;
	let visibility: Mock;

	const setup = (isEnabled = true) => {
		TestBed.configureTestingModule({
			providers: [
				provideRouter([
					{ path: 'home', component: PageComponent },
					{ path: 'books', component: PageComponent },
					{ path: 'auth/login', component: PageComponent },
				]),
				provideLocationMocks(),
				{
					provide: SwUpdate,
					useValue: {
						isEnabled,
						versionUpdates,
						unrecoverable,
						checkForUpdate,
					},
				},
				{
					provide: WINDOW,
					useValue: { location: { assign, replace } },
				},
				{ provide: NetworkStatusService, useValue: { isOnline } },
				{ provide: FullscreenService, useValue: { isFullscreen } },
			],
		});
		router = TestBed.inject(Router);
		TestBed.inject(UpdateService).start();
	};

	beforeEach(() => {
		isOnline.set(true);
		isFullscreen.set(false);
		versionUpdates = new Subject();
		unrecoverable = new Subject();
		checkForUpdate = vi
			.fn()
			.mockName('checkForUpdate')
			.mockResolvedValue(false);
		assign = vi.fn().mockName('location.assign');
		replace = vi.fn().mockName('location.replace');
		visibility = vi
			.spyOn(document, 'visibilityState', 'get')
			.mockReturnValue('visible');
	});

	describe('changing pages', () => {
		beforeEach(async () => {
			setup();
			await router.navigateByUrl('/home');
		});

		it('should open the next page in the new version', async () => {
			versionUpdates.next(VERSION_READY);
			expect(assign).not.toHaveBeenCalled();

			const opened = await router.navigateByUrl('/books?page=2');

			expect(assign).toHaveBeenCalledTimes(1);

			expect(assign).toHaveBeenCalledWith('/books?page=2');
			expect(opened).toBe(false);
			expect(router.url).toBe('/home');
		});

		it('should navigate inside the app while there is no new version', async () => {
			versionUpdates.next({
				type: 'VERSION_DETECTED',
				version: { hash: 'new' },
			});
			await router.navigateByUrl('/books');

			expect(assign).not.toHaveBeenCalled();
			expect(router.url).toBe('/books');
		});

		it('should leave a broken version on the next page', async () => {
			unrecoverable.next({
				type: 'UNRECOVERABLE_STATE',
				reason: 'missing chunk',
			});
			await router.navigateByUrl('/books');

			expect(assign).toHaveBeenCalledTimes(1);

			expect(assign).toHaveBeenCalledWith('/books');
		});

		it('should not add to the history when the page asked to be replaced', async () => {
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books', { replaceUrl: true });

			expect(replace).toHaveBeenCalledTimes(1);

			expect(replace).toHaveBeenCalledWith('/books');
			expect(assign).not.toHaveBeenCalled();
		});

		it('should stay in the page when only its filters change', async () => {
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/home?tag=1');

			expect(assign).not.toHaveBeenCalled();
			expect(router.url).toBe('/home?tag=1');
		});

		it('should keep Back and Forward working', async () => {
			router.setUpLocationChangeListener();
			await router.navigateByUrl('/books');
			versionUpdates.next(VERSION_READY);

			const returned = firstValueFrom(
				router.events.pipe(filter(() => router.url === '/home')),
			);
			TestBed.inject(Location).back();
			await returned;

			expect(assign).not.toHaveBeenCalled();
		});

		it('should wait for a download, which a full load would interrupt', async () => {
			const download = new Subject<void>();
			const tracked = TestBed.inject(OngoingWorkService).track(() =>
				firstValueFrom(download),
			);
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books');
			expect(assign).not.toHaveBeenCalled();

			download.next();
			await tracked;
			await router.navigateByUrl('/home');
			expect(assign).toHaveBeenCalledTimes(1);
			expect(assign).toHaveBeenCalledWith('/home');
		});

		it('should not take the reader out of fullscreen', async () => {
			isFullscreen.set(true);
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books');

			expect(assign).not.toHaveBeenCalled();
		});

		it('should let a sign-in start sending what was read as a guest', async () => {
			await router.navigateByUrl('/auth/login');
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/home');
			expect(assign).not.toHaveBeenCalled();

			await router.navigateByUrl('/books');
			expect(assign).toHaveBeenCalledTimes(1);
			expect(assign).toHaveBeenCalledWith('/books');
		});

		it('should not reload while someone is typing', async () => {
			const field = document.createElement('input');
			document.body.append(field);
			field.focus();
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books');
			field.remove();
			expect(assign).not.toHaveBeenCalled();

			await router.navigateByUrl('/home');
			expect(assign).toHaveBeenCalledTimes(1);
			expect(assign).toHaveBeenCalledWith('/home');
		});

		it('should not erase the notice that explains why the page changed', async () => {
			const notice = TestBed.inject(NotificationService).showToast(
				'Sua sessão expirou',
				'warning',
			);
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books');
			expect(assign).not.toHaveBeenCalled();

			notice.dismiss();
			await router.navigateByUrl('/home');
			expect(assign).toHaveBeenCalledTimes(1);
			expect(assign).toHaveBeenCalledWith('/home');
		});

		it('should keep navigating inside the app while offline', async () => {
			isOnline.set(false);
			versionUpdates.next(VERSION_READY);
			await router.navigateByUrl('/books');

			expect(assign).not.toHaveBeenCalled();
		});
	});

	it('should not load twice the page that is still opening', async () => {
		setup();
		versionUpdates.next(VERSION_READY);
		await router.navigateByUrl('/home');

		expect(assign).not.toHaveBeenCalled();
	});

	describe('looking for a new version', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});
		afterEach(() => {
			vi.useRealTimers();
		});

		const changeVisibility = (state: DocumentVisibilityState) => {
			visibility.mockReturnValue(state);
			document.dispatchEvent(new Event('visibilitychange'));
		};

		it('should check when the reader returns to the tab', () => {
			setup();
			changeVisibility('hidden');
			expect(checkForUpdate).not.toHaveBeenCalled();

			changeVisibility('visible');
			expect(checkForUpdate).toHaveBeenCalledTimes(1);
		});

		it('should check at most once a minute when switching tabs', () => {
			setup();
			changeVisibility('visible');
			changeVisibility('visible');
			expect(checkForUpdate).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(MINUTE + 1);
			changeVisibility('visible');
			expect(checkForUpdate).toHaveBeenCalledTimes(2);
		});

		it('should check every hour, but only in the tab being used', () => {
			setup();
			vi.advanceTimersByTime(60 * MINUTE);
			expect(checkForUpdate).toHaveBeenCalledTimes(1);

			visibility.mockReturnValue('hidden');
			vi.advanceTimersByTime(60 * MINUTE);
			expect(checkForUpdate).toHaveBeenCalledTimes(1);
		});

		it('should keep checking after a failed check', async () => {
			vi.spyOn(console, 'warn').mockReturnValue(undefined);
			checkForUpdate.mockRejectedValue(new Error('sem rede'));
			setup();
			changeVisibility('visible');
			await Promise.resolve();
			vi.advanceTimersByTime(60 * MINUTE);

			expect(checkForUpdate).toHaveBeenCalledTimes(2);
		});
	});

	it('should do nothing without a service worker, as in development', async () => {
		setup(false);
		await router.navigateByUrl('/home');
		versionUpdates.next(VERSION_READY);
		document.dispatchEvent(new Event('visibilitychange'));
		await router.navigateByUrl('/books');

		expect(checkForUpdate).not.toHaveBeenCalled();
		expect(assign).not.toHaveBeenCalled();
		expect(router.url).toBe('/books');
	});
});
