import {
	HttpClient,
	provideHttpClient,
	withInterceptors,
} from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { firstValueFrom, Subject } from 'rxjs';
import { httpClientResponseInterceptor } from './http-client-response.interceptor';
import { writeTrackingInterceptor } from './write-tracking.interceptor';

describe('writeTrackingInterceptor', () => {
	let refreshed: Subject<{
		accessToken: string;
	}>;
	let http: HttpClient;
	let server: HttpTestingController;
	let ongoingWork: OngoingWorkService;

	beforeEach(() => {
		refreshed = new Subject();
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(
					withInterceptors([
						writeTrackingInterceptor,
						httpClientResponseInterceptor,
					]),
				),
				provideHttpClientTesting(),
				{
					provide: UserTokenService,
					useValue: {
						hasValidRefreshToken: true,
						refreshTokens: () => refreshed,
					},
				},
			],
		});
		http = TestBed.inject(HttpClient);
		server = TestBed.inject(HttpTestingController);
		ongoingWork = TestBed.inject(OngoingWorkService);
	});

	it('should hold site updates until a file is sent', () => {
		http.post('/cover', new FormData()).subscribe();
		expect(ongoingWork.isWorking()).toBe(true);

		server.expectOne('/cover').flush({});
		expect(ongoingWork.isWorking()).toBe(false);
	});

	it('should release site updates when sending the file fails', () => {
		http.post('/cover', new FormData()).subscribe({ error: () => {} });
		server
			.expectOne('/cover')
			.flush(null, { status: 500, statusText: 'Error' });

		expect(ongoingWork.isWorking()).toBe(false);
	});

	it('should keep holding site updates while an expired session is renewed to resend the file', () => {
		http.post('/cover', new FormData()).subscribe();
		server
			.expectOne('/cover')
			.flush(null, { status: 401, statusText: 'Unauthorized' });
		expect(ongoingWork.isWorking()).toBe(true);

		refreshed.next({ accessToken: 'new' });
		refreshed.complete();
		server.expectOne('/cover').flush({});
		expect(ongoingWork.isWorking()).toBe(false);
	});

	it('should hold site updates between the items of a bulk action', async () => {
		const erase = async () => {
			for (const id of ['c1', 'c2']) {
				await firstValueFrom(http.delete(`/chapters/${id}`));
			}
		};
		const erased = erase();
		server.expectOne('/chapters/c1').flush({});
		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBe(true);

		server.expectOne('/chapters/c2').flush({});
		await erased;
		expect(ongoingWork.isWorking()).toBe(false);
	});

	it('should not hold site updates while only reading data', () => {
		http.get('/books').subscribe();
		expect(ongoingWork.isWorking()).toBe(false);
		server.expectOne('/books').flush({});
	});
});
