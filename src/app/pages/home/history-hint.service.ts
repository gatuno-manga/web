import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';

const STORAGE_KEY = '@gatuno/home-history';
const ATTRIBUTE = 'data-home-history';

/** What the reader's part of the home had on the last visit. */
export type HistoryLayout = 'hero' | 'hero-and-shelf';

/**
 * The server does not know the reading history, which lives in the browser.
 * Remembering whether there was one lets the page reserve its space before the
 * first paint, instead of pushing the content down once the history is read.
 */
@Injectable({ providedIn: 'root' })
export class HistoryHintService {
	private readonly document = inject(DOCUMENT);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	apply() {
		if (this.isBrowser) {
			this.setAttribute(this.read());
			return;
		}
		const script = this.document.createElement('script');
		script.textContent = `try{var h=localStorage.getItem('${STORAGE_KEY}');if(h)document.documentElement.setAttribute('${ATTRIBUTE}',h)}catch(e){}`;
		this.document.head.appendChild(script);
	}

	/** Whether this page was painted with room for the shelf of ongoing books. */
	reservesShelf(): boolean {
		return (
			this.document.documentElement.getAttribute(ATTRIBUTE) ===
			('hero-and-shelf' satisfies HistoryLayout)
		);
	}

	remember(layout: HistoryLayout | null) {
		this.setAttribute(layout);
		try {
			if (layout) localStorage.setItem(STORAGE_KEY, layout);
			else localStorage.removeItem(STORAGE_KEY);
		} catch {
			// Storage can be blocked; the hint is only an optimisation.
		}
	}

	private read(): string | null {
		try {
			return localStorage.getItem(STORAGE_KEY);
		} catch {
			return null;
		}
	}

	private setAttribute(layout: string | null) {
		const root = this.document.documentElement;
		if (layout) root.setAttribute(ATTRIBUTE, layout);
		else root.removeAttribute(ATTRIBUTE);
	}
}
