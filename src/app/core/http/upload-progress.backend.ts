import {
	FetchBackend,
	HttpBackend,
	HttpEvent,
	HttpRequest,
	HttpXhrBackend,
} from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';

/**
 * Sends by XHR only what asks for the progress of the upload, which `fetch`
 * cannot report. The service worker would answer for the request and hide the
 * progress too, so these requests go around it.
 */
@Injectable()
export class UploadProgressBackend implements HttpBackend {
	private readonly fetchBackend = inject(FetchBackend);
	private readonly injector = inject(Injector);

	handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
		if (!request.reportUploadProgress) {
			return this.fetchBackend.handle(request);
		}
		return this.injector
			.get(HttpXhrBackend)
			.handle(request.clone({ setParams: { 'ngsw-bypass': 'true' } }));
	}
}
