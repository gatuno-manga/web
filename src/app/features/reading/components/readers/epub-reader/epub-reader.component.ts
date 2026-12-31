import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	effect,
	Injector,
	inject,
	input,
	output,
	SecurityContext,
	signal,
	viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import {
	anchorClass,
	Epub,
	EpubTocEntry,
	openEpub,
	parseInternalLink,
} from '@features/reading/utils/epub';
import { readingMinutes } from '@features/reading/utils/reading-time';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import {
	TextProgressEvent,
	TextReaderComponent,
} from '../text-reader/text-reader.component';

@Component({
	selector: 'app-epub-reader',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [IconsComponent, TextReaderComponent],
	templateUrl: './epub-reader.component.html',
	styleUrl: './epub-reader.component.scss',
	host: { '(click)': 'onClick($event)' },
})
export class EpubReaderComponent {
	src = input.required<string>();
	languageCode = input<string>();
	/** Counts the pages of the whole book, not only of the open section. */
	progressChange = output<TextProgressEvent>();
	/** The reader scrolled or chose a section, as opposed to a change of layout or a jump. */
	readerMove = output<void>();
	dyslexiaModeOff = output<void>();

	private sanitizer = inject(DomSanitizer);
	private injector = inject(Injector);
	private host = inject<ElementRef<HTMLElement>>(ElementRef);

	private textReader = viewChild(TextReaderComponent);
	private textHost = viewChild('text', { read: ElementRef });

	protected epub = signal<Epub | null>(null);
	loadError = signal(false);
	private sectionIndex = signal(0);
	/** How much of the open section was read, from 0 to 1. */
	private sectionProgress = signal(0);
	private chosenEntry = signal<EpubTocEntry | null>(null);
	protected content = signal({ title: '', html: '' });
	private imageUrls: string[] = [];

	toc = computed(() => this.epub()?.toc ?? []);

	currentEntry = computed(() => {
		const chosen = this.chosenEntry();
		return chosen?.section === this.sectionIndex()
			? chosen
			: this.entryOf(this.sectionIndex());
	});

	isFirstSection = computed(() => this.sectionIndex() === 0);

	/** Also true when the book did not open: there is nothing else to read. */
	isLastSection = computed(() => {
		const sections = this.epub()?.sections.length ?? 0;
		return (
			this.loadError() ||
			(sections > 0 && this.sectionIndex() === sections - 1)
		);
	});

	minutesLeft = computed(() => {
		const section = this.epub()?.sections[this.sectionIndex()];
		return section
			? Math.ceil(
					readingMinutes(section.words) *
						(1 - this.sectionProgress()),
				)
			: 0;
	});

	protected nextTitle = computed(() => {
		const next = this.sectionIndex() + 1;
		const entry = this.entryOf(next);
		return entry?.section === next ? entry.title : '';
	});

	protected language = computed(
		() => this.languageCode() || this.epub()?.language,
	);

	constructor() {
		effect((onCleanup) => {
			const loading = new AbortController();
			onCleanup(() => loading.abort());
			void this.load(this.src(), loading.signal);
		});
		inject(DestroyRef).onDestroy(() => this.releaseImages());
	}

	private async load(src: string, signal: AbortSignal): Promise<void> {
		this.epub.set(null);
		this.loadError.set(false);
		try {
			const response = await fetch(src, { signal });
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = new Uint8Array(await response.arrayBuffer());
			if (signal.aborted) return;
			this.epub.set(openEpub(data));
			this.showSection(0);
		} catch (error) {
			if (signal.aborted) return;
			console.error('EPUB loading error:', error);
			this.loadError.set(true);
		}
	}

	isReady(): boolean {
		return !!this.textReader();
	}

	/** False when there is no next section, so that the next chapter opens. */
	next(): boolean {
		if (this.isLastSection() || !this.epub()) return false;
		this.openSection(this.sectionIndex() + 1);
		return true;
	}

	/** False when there is no previous section. */
	previous(): boolean {
		if (this.isFirstSection()) return false;
		this.openSection(this.sectionIndex() - 1);
		return true;
	}

	openEntry(entry: EpubTocEntry): void {
		this.openSection(entry.section, entry.anchor);
		this.chosenEntry.set(entry);
	}

	/** Takes a page counted from the start of the book, as progressChange gives it. */
	scrollToPage(pageIndex: number): void {
		const sections = this.epub()?.sections ?? [];
		let page = pageIndex;
		for (const [index, { pages }] of sections.entries()) {
			if (page < pages) {
				this.scrollToSection(index, page / pages);
				return;
			}
			page -= pages;
		}
	}

	scrollToPercentage(percentage: number): void {
		const sections = this.epub()?.sections ?? [];
		let pages = (percentage / 100) * this.totalPages();
		for (const [index, section] of sections.entries()) {
			if (pages <= section.pages) {
				this.scrollToSection(index, pages / section.pages);
				return;
			}
			pages -= section.pages;
		}
	}

	moveRuler(lines: number): void {
		this.textReader()?.moveRuler(lines);
	}

	protected onSectionProgress(event: TextProgressEvent): void {
		this.sectionProgress.set(event.scrollPercentage / 100);
		this.emitProgress();
	}

	protected onClick(event: MouseEvent): void {
		const link = (event.target as Element).closest('a[href^="#"]');
		const target = parseInternalLink(link?.getAttribute('href') ?? '');
		if (!target) return;
		event.preventDefault();
		this.openSection(target.section, target.anchor);
	}

	private openSection(index: number, anchor = ''): void {
		this.readerMove.emit();
		if (index !== this.sectionIndex()) this.showSection(index);
		this.afterRender(() => {
			// So that a screen reader goes on from the start of the section.
			this.textHost()?.nativeElement.focus({ preventScroll: true });
			const target =
				anchor &&
				this.host.nativeElement.getElementsByClassName(
					anchorClass(anchor),
				)[0];
			if (target) target.scrollIntoView({ behavior: 'instant' });
			else window.scrollTo({ top: 0, behavior: 'instant' });
		});
	}

	private scrollToSection(index: number, progress: number): void {
		if (index !== this.sectionIndex()) this.showSection(index);
		this.afterRender(() =>
			this.textReader()?.scrollToPercentage(progress * 100),
		);
	}

	private showSection(index: number): void {
		const epub = this.epub();
		if (!epub) return;

		this.releaseImages();
		const entry = this.entryOf(index);
		const starts = entry?.section === index;
		const { title, html } = epub.readSection(
			index,
			{
				title: starts ? entry.title : '',
				part: entry?.part ?? '',
			},
			(image) => {
				const url = URL.createObjectURL(image);
				this.imageUrls.push(url);
				return url;
			},
		);
		this.content.set({
			title,
			html: this.sanitizer.sanitize(SecurityContext.HTML, html) ?? '',
		});
		this.sectionIndex.set(index);
		this.sectionProgress.set(0);
		this.emitProgress();
	}

	/** The entry of a section, or the one before it when it has none. */
	private entryOf(section: number): EpubTocEntry | null {
		const toc = this.toc();
		let index = toc.findIndex((entry) => entry.section === section);
		if (index < 0) {
			return (
				toc.filter((entry) => entry.section < section).at(-1) ?? null
			);
		}
		// A part without a page of its own shares the one of its first child.
		while (
			toc[index + 1]?.depth > toc[index].depth &&
			toc[index + 1].section === section &&
			toc[index + 1].anchor === toc[index].anchor
		) {
			index++;
		}
		return toc[index];
	}

	private totalPages(): number {
		return (this.epub()?.sections ?? []).reduce(
			(total, { pages }) => total + pages,
			0,
		);
	}

	private emitProgress(): void {
		const sections = this.epub()?.sections ?? [];
		const index = this.sectionIndex();
		const pagesBefore = sections
			.slice(0, index)
			.reduce((total, { pages }) => total + pages, 0);
		const { pages } = sections[index];
		const read = this.sectionProgress() * pages;
		const totalPages = this.totalPages();

		this.progressChange.emit({
			pageIndex: pagesBefore + Math.min(Math.floor(read), pages - 1),
			totalPages,
			scrollPercentage: ((pagesBefore + read) / totalPages) * 100,
		});
	}

	private afterRender(callback: () => void): void {
		afterNextRender(callback, { injector: this.injector });
	}

	private releaseImages(): void {
		for (const url of this.imageUrls) URL.revokeObjectURL(url);
		this.imageUrls = [];
	}
}
