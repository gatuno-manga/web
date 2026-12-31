import {
	ChangeDetectionStrategy,
	Component,
	computed,
	model,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UrlTransformPipe } from '@shared/utils/pipes/url-transform-pipe';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { SortableListComponent } from '../sortable-list/sortable-list.component';

@Component({
	selector: 'app-source-list',
	imports: [
		FormsModule,
		ButtonComponent,
		TextInputComponent,
		SortableListComponent,
		UrlTransformPipe,
	],
	templateUrl: './source-list.component.html',
	styleUrl: './source-list.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SourceListComponent {
	urls = model.required<string[]>();

	newUrl = signal('');
	urlError = signal('');
	protected errors = computed(() =>
		this.urlError() ? { url: this.urlError() } : null,
	);

	protected sourceName = (url: string) => url;

	setNewUrl(url: string): void {
		this.newUrl.set(url);
		this.urlError.set('');
	}

	addSource(): void {
		const url = this.newUrl().trim();
		if (!url) return;

		const error = this.validate(url);
		this.urlError.set(error);
		if (error) return;

		this.urls.update((current) => [...current, url]);
		this.newUrl.set('');
	}

	private validate(url: string): string {
		if (!URL.canParse(url)) {
			return 'URL inválida. Exemplo: https://example.com/manga';
		}
		if (!['http:', 'https:'].includes(new URL(url).protocol)) {
			return 'A URL deve começar com http:// ou https://';
		}

		const key = this.normalizeUrlForComparison(url);
		const isDuplicate = this.urls().some(
			(existing) => this.normalizeUrlForComparison(existing) === key,
		);
		return isDuplicate ? 'Esta fonte já está na lista.' : '';
	}

	private normalizeUrlForComparison(url: string): string {
		try {
			const urlObj = new URL(url);
			return `${urlObj.protocol}//${urlObj.hostname}${urlObj.pathname}${urlObj.search}${urlObj.hash}`
				.toLowerCase()
				.replace(/\/$/, '');
		} catch {
			return url.toLowerCase();
		}
	}
}
