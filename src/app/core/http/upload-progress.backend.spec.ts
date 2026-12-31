import {
	FetchBackend,
	HttpBackend,
	HttpClient,
	HttpHeaders,
	HttpRequest,
	HttpResponse,
	HttpXhrBackend,
	provideHttpClient,
	withFetch,
} from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { UploadProgressBackend } from './upload-progress.backend';
import { withUploadProgress } from './with-upload-progress';

describe('UploadProgressBackend', () => {
	const backend = () => ({
		handle: vi
			.fn()
			.mockName('handle')
			.mockImplementation((_: HttpRequest<unknown>) =>
				of(
					{ type: 1, loaded: 1, total: 4 },
					new HttpResponse({ body: 'ok' }),
				),
			),
	});
	let fetchBackend: ReturnType<typeof backend>;
	let xhrBackend: ReturnType<typeof backend>;
	let http: HttpClient;

	beforeEach(() => {
		fetchBackend = backend();
		xhrBackend = backend();
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(withFetch()),
				{ provide: HttpBackend, useClass: UploadProgressBackend },
				{ provide: FetchBackend, useValue: fetchBackend },
				{ provide: HttpXhrBackend, useValue: xhrBackend },
			],
		});
		http = TestBed.inject(HttpClient);
	});

	it('goes around the service worker, which would hide the progress', () => {
		const progress: number[] = [];
		let body: unknown;

		http.patch('/image', 'x', {
			observe: 'events',
			reportUploadProgress: true,
			headers: new HttpHeaders({ a: 'b' }),
		})
			.pipe(withUploadProgress((value) => progress.push(value)))
			.subscribe((value) => {
				body = value;
			});

		const [sent] = vi.mocked(xhrBackend.handle).mock.lastCall!;
		expect(sent.urlWithParams).toContain('ngsw-bypass');
		expect(progress).toEqual([0.25]);
		expect(body).toBe('ok');
		expect(fetchBackend.handle).not.toHaveBeenCalled();
	});

	it('leaves every other request to fetch', () => {
		http.patch('/image', 'x').subscribe();

		expect(xhrBackend.handle).not.toHaveBeenCalled();
		const [sent] = vi.mocked(fetchBackend.handle).mock.lastCall!;
		expect(sent.urlWithParams).toBe('/image');
	});
});
