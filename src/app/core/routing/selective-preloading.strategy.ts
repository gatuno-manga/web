import { Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, Observable } from 'rxjs';

/** Pré-carrega apenas as rotas marcadas com `data: { preload: true }`. */
@Injectable({
	providedIn: 'root',
})
export class SelectivePreloadingStrategy implements PreloadingStrategy {
	preload(route: Route, load: () => Observable<unknown>) {
		return route.data?.['preload'] === true ? load() : EMPTY;
	}
}
