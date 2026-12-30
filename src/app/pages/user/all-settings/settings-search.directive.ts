import {
	afterRenderEffect,
	Directive,
	ElementRef,
	inject,
	input,
	signal,
} from '@angular/core';
import { normalizeText } from '@features/user/utils/normalize-text';

const PAGE = 'app-settings-page';
// .settings-group and .setting-item come from the reader form, which has its own markup.
const GROUP = 'app-settings-section, .settings-group';
const ROW = 'app-settings-row, [data-setting], .setting-item';

/**
 * Hides the settings that do not match the search. It reads the rendered text,
 * so the search always agrees with what is on the pages.
 */
@Directive({
	selector: '[appSettingsSearch]',
	exportAs: 'settingsSearch',
})
export class SettingsSearchDirective {
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

	query = input.required<string>({ alias: 'appSettingsSearch' });
	readonly hasMatches = signal(true);

	constructor() {
		afterRenderEffect((onCleanup) => {
			const words = normalizeText(this.query())
				.split(/\s+/)
				.filter(Boolean);
			this.apply(words);
			if (!words.length) return;

			// Tags, sessions and other lists arrive after the search started.
			const observer = new MutationObserver(() => this.apply(words));
			observer.observe(this.host.nativeElement, {
				childList: true,
				characterData: true,
				subtree: true,
			});
			onCleanup(() => observer.disconnect());
		});
	}

	private apply(words: string[]): void {
		const pages = this.queryAll(this.host.nativeElement, PAGE);
		const shown = pages.filter((page) => this.applyToPage(page, words));
		this.hasMatches.set(!words.length || shown.length > 0);
	}

	private applyToPage(page: HTMLElement, words: string[]): boolean {
		const title = page.querySelector('h2')?.textContent ?? '';
		const groups = this.queryAll(page, GROUP);
		const shown = (groups.length ? groups : [page]).filter((group) =>
			this.applyToGroup(group, title, words),
		);
		this.toggle(page, shown.length > 0);
		if (groups.length) {
			this.toggleOutsideGroups(page, groups, !words.length);
		}
		return shown.length > 0;
	}

	private applyToGroup(
		group: HTMLElement,
		title: string,
		words: string[],
	): boolean {
		const matches = (text: string) => {
			const normalized = normalizeText(text);
			return words.every((word) => normalized.includes(word));
		};
		const groupText = `${title} ${this.textOutsideRows(group)}`;
		const rows = this.queryAll(group, ROW);
		const wholeGroup = matches(groupText);
		const shown = rows.filter((row) => {
			const visible =
				wholeGroup || matches(`${groupText} ${row.textContent}`);
			this.toggle(row, visible);
			return visible;
		});

		const visible = wholeGroup || shown.length > 0;
		this.toggle(group, visible);
		return visible;
	}

	/** What belongs to the whole page, such as "Sair da conta", is not a result. */
	private toggleOutsideGroups(
		parent: HTMLElement,
		groups: HTMLElement[],
		visible: boolean,
	): void {
		for (const child of Array.from(parent.children) as HTMLElement[]) {
			if (groups.includes(child)) continue;
			if (groups.some((group) => child.contains(group))) {
				this.toggleOutsideGroups(child, groups, visible);
			} else {
				this.toggle(child, visible);
			}
		}
	}

	private textOutsideRows(group: HTMLElement): string {
		const walker = document.createTreeWalker(
			group,
			NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
			(node) => {
				if (node instanceof Text) return NodeFilter.FILTER_ACCEPT;
				return (node as Element).matches(ROW)
					? NodeFilter.FILTER_REJECT
					: NodeFilter.FILTER_SKIP;
			},
		);
		let text = '';
		while (walker.nextNode()) text += ` ${walker.currentNode.textContent}`;
		return text;
	}

	private queryAll(root: HTMLElement, selector: string): HTMLElement[] {
		return Array.from(root.querySelectorAll<HTMLElement>(selector));
	}

	private toggle(element: HTMLElement, visible: boolean): void {
		if (visible) element.style.removeProperty('display');
		else element.style.setProperty('display', 'none', 'important');
	}
}
