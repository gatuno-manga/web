import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { routes } from './app.routes';
import { serverRoutes } from './app.routes.server';

describe('routes', () => {
	const open = async (url: string, hasValidAccessToken = false) => {
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [provideRouter(routes)],
		});
		if (hasValidAccessToken) {
			vi.spyOn(
				TestBed.inject(UserTokenService),
				'hasValidAccessToken',
				'get',
			).mockReturnValue(true);
		}
		const harness = await RouterTestingHarness.create(url);
		return {
			page: harness.fixture.nativeElement as HTMLElement,
			url: TestBed.inject(Router).url,
		};
	};

	for (const url of ['/some/nonexistent/url', '/auth/nope', '/user/nope']) {
		it(`should say that ${url} does not exist and offer a way out`, async () => {
			const { page, url: opened } = await open(url);

			expect(opened).toBe(url);
			expect(page.querySelector('app-header')).not.toBeNull();
			expect(
				page.querySelector('app-not-found a')?.getAttribute('href'),
			).toBe('/home');
		});
	}

	it('should open the login page from /auth, keeping where to return to', async () => {
		const { url } = await open('/auth?returnUrl=%2Flibrary');

		expect(url).toBe('/auth/login?returnUrl=%2Flibrary');
	});

	it('should not show the login page to who is already logged in', async () => {
		const { url } = await open('/auth', true);

		expect(url).toBe('/home');
	});

	it('should list every page for the server, which answers 404 to the others', () => {
		const layout = routes.find(({ path }) => path === '');
		const pages = (layout?.children ?? [])
			.map(({ path }) => path)
			.filter((path) => path !== '**');
		const listed = serverRoutes.map(({ path }) => path.replace('/**', ''));

		expect(pages.length).toBeGreaterThan(0);
		expect(pages.filter((path) => !listed.includes(path ?? ''))).toEqual(
			[],
		);
	});
});
