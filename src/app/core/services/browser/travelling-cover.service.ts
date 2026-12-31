import { Injectable, signal } from '@angular/core';

/** The name that joins both covers, also used in `_motion.scss`. */
const TRANSITION_NAME = 'book-cover';

interface TravellingCover {
	bookId: string;
	/** The small cover, already loaded, shown until the large one arrives. */
	image: string | null;
}

/** Takes the cover of a card to the page of its book. */
@Injectable({
	providedIn: 'root',
})
export class TravellingCoverService {
	private chosen: (TravellingCover & { element: HTMLElement }) | null = null;
	private current = signal<TravellingCover | null>(null);

	/** The cover that was taken to the page of the last book opened. */
	readonly arrived = this.current.asReadonly();
	/** While it moves the page must keep the element it is going to. */
	readonly moving = signal(false);

	/** Called when a card is clicked, before the navigation starts. */
	choose(bookId: string, element: HTMLElement): void {
		const image = element.querySelector<HTMLImageElement>('.cover-image');
		const hasLoaded = !!image?.complete && image.naturalWidth > 0;
		// The list of downloads revokes its addresses when it is left.
		const outlivesList = !image?.currentSrc.startsWith('blob:');
		this.chosen = {
			bookId,
			element,
			image: hasLoaded && outlivesList ? image.currentSrc : null,
		};
	}

	travel(destination: string[], finished: Promise<unknown>): void {
		const chosen = this.chosen;
		this.stay();
		if (!chosen?.element.isConnected) return;
		if (destination.join('/') !== `books/${chosen.bookId}`) return;

		chosen.element.style.viewTransitionName = TRANSITION_NAME;
		this.current.set({ bookId: chosen.bookId, image: chosen.image });
		this.moving.set(true);

		const end = () => {
			chosen.element.style.viewTransitionName = '';
			this.moving.set(false);
		};
		finished.then(end, end);
	}

	/** Forgets the cover, when the next page is not reached from it. */
	stay(): void {
		this.chosen = null;
		this.current.set(null);
	}
}
