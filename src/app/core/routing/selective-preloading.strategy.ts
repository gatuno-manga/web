import { ApplicationRef, Injectable, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, from, Observable, switchMap } from 'rxjs';

/**
 * Pré-carrega apenas as rotas marcadas com `data: { preload: true }`, depois que
 * a página aberta termina de carregar, para não disputar a rede com ela.
 */
@Injectable({
	providedIn: 'root',
})
export class SelectivePreloadingStrategy implements PreloadingStrategy {
	private readonly appRef = inject(ApplicationRef);

	preload(route: Route, load: () => Observable<unknown>) {
		if (route.data?.['preload'] !== true) return EMPTY;
		return from(this.appRef.whenStable()).pipe(switchMap(load));
	}
}
