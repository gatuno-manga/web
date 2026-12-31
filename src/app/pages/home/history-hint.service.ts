import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';

const STORAGE_KEY = '@gatuno/home-history';
const COVERS_STORAGE_KEY = '@gatuno/home-history-covers';
const ATTRIBUTE = 'data-home-history';
/** Followed by the position of the cover: the hero is 0, the shelf starts at 1. */
const COVER_PROPERTY = '--home-history-cover-';
/** The hero and the cards that fit across a phone, where the shelf has the largest covers. */
const MAX_COVERS = 4;

/** What the reader's part of the home had on the last visit. */
export type HistoryLayout = 'hero' | 'hero-and-shelf';

/**
 * The server does not know the reading history, which lives in the browser.
 * Remembering whether there was one lets the page reserve its space before the
 * first paint, instead of pushing the content down once the history is read.
 * The first covers are remembered too, because they are the largest images of the
 * page and would otherwise wait for the scripts and for the API.
 */
@Injectable({ providedIn: 'root' })
export class HistoryHintService {
	private readonly document = inject(DOCUMENT);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	apply() {
		if (this.isBrowser) {
			this.setAttribute(this.read(STORAGE_KEY));
			this.setCovers(this.readCovers());
			return;
		}
		const script = this.document.createElement('script');
		script.textContent = `try{var r=document.documentElement,h=localStorage.getItem('${STORAGE_KEY}');if(h){r.setAttribute('${ATTRIBUTE}',h);JSON.parse(localStorage.getItem('${COVERS_STORAGE_KEY}')||'[]').forEach(function(c,i){if(c)r.style.setProperty('${COVER_PROPERTY}'+i,'url('+JSON.stringify(c)+')')})}}catch(e){}`;
		this.document.head.appendChild(script);
	}

	/** Whether this page was painted with room for the shelf of ongoing books. */
	reservesShelf(): boolean {
		return (
			this.document.documentElement.getAttribute(ATTRIBUTE) ===
			('hero-and-shelf' satisfies HistoryLayout)
		);
	}

	/** Whether this page was painted with that cover in the place of the hero. */
	showsHeroCover(cover: string | null): boolean {
		return !!cover && this.readCovers()[0] === cover;
	}

	/** @param covers The one of the hero, then the ones of the shelf. */
	remember(layout: HistoryLayout | null, covers: (string | null)[] = []) {
		const firstCovers = covers.slice(0, MAX_COVERS);
		this.setAttribute(layout);
		this.setCovers(firstCovers);
		this.write(STORAGE_KEY, layout);
		this.write(
			COVERS_STORAGE_KEY,
			firstCovers.length > 0 ? JSON.stringify(firstCovers) : null,
		);
	}

	private readCovers(): (string | null)[] {
		try {
			return JSON.parse(this.read(COVERS_STORAGE_KEY) ?? '[]');
		} catch {
			return [];
		}
	}

	private write(key: string, value: string | null) {
		try {
			if (value) localStorage.setItem(key, value);
			else localStorage.removeItem(key);
		} catch {
			// Storage can be blocked; the hint is only an optimisation.
		}
	}

	private read(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}

	private setCovers(covers: (string | null)[]) {
		const { style } = this.document.documentElement;
		for (let i = 0; i < MAX_COVERS; i++) {
			const cover = covers[i];
			const property = COVER_PROPERTY + i;
			if (cover) {
				style.setProperty(property, `url(${JSON.stringify(cover)})`);
			} else {
				style.removeProperty(property);
			}
		}
	}

	private setAttribute(layout: string | null) {
		const root = this.document.documentElement;
		if (layout) root.setAttribute(ATTRIBUTE, layout);
		else root.removeAttribute(ATTRIBUTE);
	}
}
