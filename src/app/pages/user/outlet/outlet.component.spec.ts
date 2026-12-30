import {
	Component,
	provideZonelessChangeDetection,
	signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '@core/services/auth/auth.service';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { SearchService } from '@features/user/services/search.service';
import { of } from 'rxjs';
import { OutletComponent } from './outlet.component';

@Component({ template: '<p class="page">Página</p>' })
class PageComponent {}

describe('OutletComponent', () => {
	const signedIn = signal(true);
	const isOffline = signal(false);
	const authService = { logout: jasmine.createSpy().and.returnValue(of({})) };
	let harness: RouterTestingHarness;
	let element: HTMLElement;

	const open = async (page: string) => {
		await harness.navigateByUrl(`/user/${page}`);
		await harness.fixture.whenStable();
		element = harness.routeNativeElement as HTMLElement;
	};
	const search = async (text: string) => {
		const input = element.querySelector('input') as HTMLInputElement;
		input.value = text;
		input.dispatchEvent(new Event('input'));
		await harness.fixture.whenStable();
	};

	beforeEach(async () => {
		signedIn.set(true);
		isOffline.set(false);
		authService.logout.calls.reset();
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				provideRouter([
					{
						path: 'user',
						component: OutletComponent,
						children: ['all', 'filter', 'security'].map((path) => ({
							path,
							component: PageComponent,
						})),
					},
					{ path: '', pathMatch: 'full', component: PageComponent },
				]),
				{ provide: AuthService, useValue: authService },
				{ provide: NetworkStatusService, useValue: { isOffline } },
				{
					provide: UserTokenService,
					useValue: { hasValidAccessTokenSignal: signedIn },
				},
			],
		});
		harness = await RouterTestingHarness.create();
	});

	it('marks the open page in the menu', async () => {
		await open('filter');

		expect(
			element.querySelector('[aria-current=page]')?.textContent?.trim(),
		).toBe('Filtro');
	});

	it('takes the search to the page that shows the results', async () => {
		await open('filter');
		await search('borrar');

		expect(TestBed.inject(Router).url).toBe('/user/all');
		expect(TestBed.inject(SearchService).query()).toBe('borrar');
	});

	it('forgets the search when another page opens', async () => {
		await open('all');
		await search('borrar');
		await open('filter');

		expect(TestBed.inject(SearchService).query()).toBe('');
		expect(element.querySelector('input')?.value).toBe('');
	});

	it('asks to sign in instead of opening the account pages', async () => {
		signedIn.set(false);
		await open('security');

		expect(element.querySelector('.page')).toBeNull();
		expect(element.querySelector('main')?.textContent).toContain(
			'Entre na sua conta',
		);
		expect(element.querySelector('nav')?.textContent).not.toContain(
			'Segurança',
		);
	});

	it('opens the other pages without an account', async () => {
		signedIn.set(false);
		await open('filter');

		expect(element.querySelector('.page')).not.toBeNull();
	});

	it('tells when the browser is offline', async () => {
		await open('filter');
		expect(element.querySelector('[role=status]')).toBeNull();

		isOffline.set(true);
		await harness.fixture.whenStable();
		expect(element.querySelector('[role=status]')?.textContent).toContain(
			'offline',
		);
	});

	it('signs out and goes home', async () => {
		await open('filter');
		element.querySelector<HTMLButtonElement>('nav button')?.click();
		await harness.fixture.whenStable();

		expect(authService.logout).toHaveBeenCalled();
		expect(TestBed.inject(Router).url).toBe('/');
	});
});
