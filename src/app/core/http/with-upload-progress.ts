import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { filter, map, OperatorFunction, pipe, tap } from 'rxjs';

/** From 0 to 1. */
export type ProgressListener = (progress: number) => void;

/** Reports the upload and lets only the body of the response through. */
export function withUploadProgress<T>(
	onProgress?: ProgressListener,
): OperatorFunction<HttpEvent<T>, T> {
	return pipe(
		tap((event) => {
			if (event.type === HttpEventType.UploadProgress && event.total) {
				onProgress?.(event.loaded / event.total);
			}
		}),
		filter((event) => event instanceof HttpResponse),
		map((response) => response.body as T),
	);
}
