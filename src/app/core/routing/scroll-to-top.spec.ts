import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import {
	ApplicationRef,
	Component,
	provideEnvironmentInitializer,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	provideRouter,
	Router,
	Scroll,
	withInMemoryScrolling,
} from '@angular/router';
import { WINDOW } from '@core/tokens/window.token';
import { filter, firstValueFrom, take } from 'rxjs';
import type { Mock } from 'vitest';
import { scrollToTopOnNewPage } from './scroll-to-top';

@Component({ template: '' })
class PageComponent {}

describe('scrollToTopOnNewPage', () => {
	let scrollTo: Mock;
	let router: Router;

	beforeEach(async () => {
		scrollTo = vi.fn().mockName('scrollTo');
		TestBed.configureTestingModule({
			providers: [
				provideRouter(
					[
						{ path: '', component: PageComponent },
						{ path: 'home', component: PageComponent },
						{ path: 'books', component: PageComponent },
						{ path: 'books/:id', component: PageComponent },
					],
					withInMemoryScrolling(),
				),
				provideLocationMocks(),
				provideEnvironmentInitializer(scrollToTopOnNewPage),
				{ provide: WINDOW, useValue: { scrollTo } },
			],
		});
		router = TestBed.inject(Router);
		// The router only reports scrolls once an application is bootstrapped.
		await afterScroll(() =>
			TestBed.inject(ApplicationRef).bootstrap(
				PageComponent,
				document.createElement('div'),
			),
		);
	});

	const afterScroll = async (navigate: () => unknown) => {
		const scrolled = firstValueFrom(
			router.events.pipe(
				filter((event) => event instanceof Scroll),
				take(1),
			),
		);
		navigate();
		await scrolled;
	};
	const open = (url: string) => afterScroll(() => router.navigateByUrl(url));

	it('should keep the position of a page that was just loaded', () => {
		expect(scrollTo).not.toHaveBeenCalled();
	});

	it('should start another page from the top', async () => {
		await open('/books/b1');

		expect(scrollTo).toHaveBeenCalledTimes(1);

		expect(scrollTo).toHaveBeenCalledWith({
			top: 0,
			behavior: 'instant',
		});
	});

	it('should leave Back to the browser, which returns to where the reader was', async () => {
		await open('/home');
		await open('/books/b1');
		scrollTo.mockClear();

		await afterScroll(() => TestBed.inject(Location).back());

		expect(router.url).toBe('/home');
		expect(scrollTo).not.toHaveBeenCalled();
	});

	it('should not move when only the query changes', async () => {
		await open('/books');
		scrollTo.mockClear();
		await open('/books?page=2');

		expect(scrollTo).not.toHaveBeenCalled();
	});
});
