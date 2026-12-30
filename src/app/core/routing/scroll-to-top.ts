import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, Scroll } from '@angular/router';
import { WINDOW } from '@core/tokens/window.token';

/**
 * Leva ao topo quando se abre outra página, e só nesse caso.
 *
 * As opções prontas de `scrollPositionRestoration` também mexem no Voltar, no F5
 * e na troca de página de uma lista, que o navegador já resolve sozinho.
 */
export function scrollToTopOnNewPage(): void {
	const router = inject(Router);
	const window = inject(WINDOW);
	let isBackOrForward = false;
	let previousPath: string | undefined;

	router.events
		.pipe(takeUntilDestroyed(inject(DestroyRef)))
		.subscribe((event) => {
			if (event instanceof NavigationStart) {
				isBackOrForward = event.navigationTrigger === 'popstate';
				previousPath = router.navigated
					? pathOf(router.url)
					: undefined;
				return;
			}
			if (!(event instanceof Scroll) || isBackOrForward) return;
			if (previousPath === undefined) return;
			if (previousPath === pathOf(router.url)) return;

			window.scrollTo({ top: 0, behavior: 'instant' });
		});
}

function pathOf(url: string): string {
	return url.split(/[?#]/)[0];
}
