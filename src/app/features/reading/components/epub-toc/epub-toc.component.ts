import { A11yModule } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	input,
	output,
	viewChild,
} from '@angular/core';
import { EpubTocEntry } from '@features/reading/utils/epub';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';

@Component({
	selector: 'app-epub-toc',
	standalone: true,
	imports: [A11yModule, IconButtonComponent, NgTemplateOutlet],
	templateUrl: './epub-toc.component.html',
	styleUrl: './epub-toc.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(keydown.escape)': 'closed.emit()' },
})
export class EpubTocComponent {
	entries = input.required<EpubTocEntry[]>();
	current = input<EpubTocEntry | null>(null);
	/** Name of the book, when the list opens over the page as a dialog. */
	dialogTitle = input('');

	selected = output<EpubTocEntry>();
	closed = output<void>();

	private body = viewChild.required<ElementRef<HTMLElement>>('body');

	constructor() {
		afterRenderEffect(() => {
			this.current();
			this.showCurrent();
		});
	}

	/** Unlike scrollIntoView, never moves the page behind the list. */
	private showCurrent(): void {
		const body = this.body().nativeElement;
		const row = body.querySelector<HTMLElement>('[aria-current]');
		if (!row) return;

		const list = body.getBoundingClientRect();
		const { top, bottom, height } = row.getBoundingClientRect();
		if (top < list.top || bottom > list.bottom) {
			body.scrollTop += top - list.top - (list.height - height) / 2;
		}
	}
}
