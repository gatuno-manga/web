import { HTTP_TRANSFER_CACHE_ORIGIN_MAP } from '@angular/common/http';
import {
	ApplicationConfig,
	inject,
	mergeApplicationConfig,
} from '@angular/core';
import { provideServerRendering } from '@angular/platform-server';
import { apiOriginMap } from '@core/interceptors/transfer-cache';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { appConfig } from './app.config';

const serverConfig: ApplicationConfig = {
	providers: [
		provideServerRendering(),
		{
			provide: HTTP_TRANSFER_CACHE_ORIGIN_MAP,
			useFactory: () => apiOriginMap(inject(ENVIRONMENT)),
		},
	],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
