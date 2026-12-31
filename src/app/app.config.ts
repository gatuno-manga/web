import { isPlatformBrowser } from '@angular/common';
import {
	FetchBackend,
	HttpBackend,
	provideHttpClient,
	withFetch,
	withInterceptors,
} from '@angular/common/http';
import {
	ApplicationConfig,
	ErrorHandler,
	inject,
	isDevMode,
	LOCALE_ID,
	PLATFORM_ID,
	provideBrowserGlobalErrorListeners,
	provideEnvironmentInitializer,
	provideZonelessChangeDetection,
} from '@angular/core';
import {
	provideClientHydration,
	withEventReplay,
	withHttpTransferCacheOptions,
	withNoIncrementalHydration,
} from '@angular/platform-browser';
import {
	provideRouter,
	withInMemoryScrolling,
	withNavigationErrorHandler,
	withPreloading,
	withRouterConfig,
	withViewTransitions,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { GlobalErrorHandler } from '@core/errors/global-error-handler';
import { UploadProgressBackend } from '@core/http/upload-progress.backend';
import { HttpClientRequestInterceptor } from '@core/interceptors/http-client-request.interceptor';
import { httpClientResponseInterceptor } from '@core/interceptors/http-client-response.interceptor';
import { isTransferable } from '@core/interceptors/transfer-cache';
import { writeTrackingInterceptor } from '@core/interceptors/write-tracking.interceptor';
import { animatePageChange } from '@core/routing/page-transition';
import { scrollToTopOnNewPage } from '@core/routing/scroll-to-top';
import { SelectivePreloadingStrategy } from '@core/routing/selective-preloading.strategy';
import { reloadOnStaleChunk } from '@core/routing/stale-chunk.handler';
import { UpdateService } from '@core/services/browser/update.service';
import { NOTIFICATIONS_ENABLED } from '@core/tokens/notifications-enabled.token';
import { NotificationSettingsService } from '@features/user/services/notification-settings.service';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
	providers: [
		provideZonelessChangeDetection(),
		{ provide: ErrorHandler, useClass: GlobalErrorHandler },
		provideBrowserGlobalErrorListeners(),
		provideRouter(
			routes,
			withRouterConfig({ onSameUrlNavigation: 'reload' }),
			withPreloading(SelectivePreloadingStrategy),
			withNavigationErrorHandler(reloadOnStaleChunk),
			withInMemoryScrolling(),
			withViewTransitions({
				skipInitialTransition: true,
				onViewTransitionCreated: animatePageChange,
			}),
		),
		provideEnvironmentInitializer(scrollToTopOnNewPage),
		provideEnvironmentInitializer(() => inject(UpdateService).start()),
		provideClientHydration(
			withEventReplay(),
			withHttpTransferCacheOptions({
				includePostRequests: true,
				filter: isTransferable,
			}),
			withNoIncrementalHydration(),
		),
		provideHttpClient(
			withFetch(),
			withInterceptors([
				// Por fora dos demais, para contar também o reenvio após um 401.
				writeTrackingInterceptor,
				HttpClientRequestInterceptor,
				httpClientResponseInterceptor,
			]),
		),
		UploadProgressBackend,
		{
			provide: HttpBackend,
			// The server uploads nothing, and Angular expects `fetch` there.
			useFactory: () =>
				isPlatformBrowser(inject(PLATFORM_ID))
					? inject(UploadProgressBackend)
					: inject(FetchBackend),
		},
		provideServiceWorker('custom-sw.js', {
			enabled: !isDevMode(),
			registrationStrategy: 'registerWhenStable:30000',
		}),
		{ provide: LOCALE_ID, useValue: 'pt-BR' },
		{
			provide: NOTIFICATIONS_ENABLED,
			useFactory: () =>
				inject(NotificationSettingsService).enableAllNotifications,
		},
	],
};
