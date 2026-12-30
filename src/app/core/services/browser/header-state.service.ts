import { Injectable, signal } from '@angular/core';

@Injectable({
	providedIn: 'root',
})
export class HeaderStateService {
	private isHidden = signal<boolean>(false);

	/** Verdadeiro nas telas que têm a própria navegação, como o leitor. */
	readonly isHiddenSignal = this.isHidden.asReadonly();

	setHidden(hidden: boolean): void {
		this.isHidden.set(hidden);
	}
}
