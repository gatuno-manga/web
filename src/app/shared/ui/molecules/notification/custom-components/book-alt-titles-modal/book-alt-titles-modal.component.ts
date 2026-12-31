import {
	ChangeDetectionStrategy,
	Component,
	input,
	OnInit,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
	AlternativeTitle,
	BookBasic,
	BookDetail,
	UpdateBookDto,
} from '@models/book.models';
import { FlagPipe } from '@shared/utils/pipes/flag.pipe';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { LANGUAGE_OPTIONS } from '../language-options';
import { SortableListComponent } from '../sortable-list/sortable-list.component';

export interface BookAltTitlesSaveEvent {
	id: string;
	data: UpdateBookDto;
}

@Component({
	selector: 'app-book-alt-titles-modal',
	imports: [
		FormsModule,
		ButtonComponent,
		TextInputComponent,
		SelectComponent,
		SortableListComponent,
		FlagPipe,
	],
	templateUrl: './book-alt-titles-modal.component.html',
	styleUrl: './book-alt-titles-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookAltTitlesModalComponent implements OnInit {
	book = input.required<BookBasic>();
	/** The dialog waits for the returned promise, and stays open if nobody closes it. */
	close =
		input.required<
			(result: BookAltTitlesSaveEvent | null) => Promise<void>
		>();

	isSaving = signal(false);
	alternativeTitles = signal<AlternativeTitle[]>([]);

	newAltTitle = signal('');
	newLanguageCode = signal<string>('');

	languageOptions = LANGUAGE_OPTIONS;
	/** Without "Desconhecido", which is what a new title has until one is chosen. */
	newLanguageOptions = LANGUAGE_OPTIONS.filter(({ value }) => value);

	protected titleName = ({ title }: AlternativeTitle) => title;

	ngOnInit(): void {
		const bookDetail = this.book() as BookBasic & BookDetail;
		// Copies: the rows are edited in place, and the book must stay as it was.
		this.alternativeTitles.set(
			(bookDetail.alternativeTitles || []).map((title) => ({ ...title })),
		);

		if (
			this.alternativeTitles().length === 0 &&
			bookDetail.alternativeTitle &&
			bookDetail.alternativeTitle.length > 0
		) {
			this.alternativeTitles.set(
				bookDetail.alternativeTitle.map((t: string) => ({
					title: t,
					languageCode: '',
					rank: 0,
				})),
			);
		}
	}

	addAltTitle(): void {
		const val = this.newAltTitle().trim();
		if (val && !this.alternativeTitles().find((t) => t.title === val)) {
			this.alternativeTitles.update((prev) => [
				...prev,
				{
					title: val,
					languageCode: this.newLanguageCode(),
					rank: prev.length,
				},
			]);
			this.newAltTitle.set('');
			this.newLanguageCode.set('');
		}
	}

	updateAltTitleLang(index: number, lang: string): void {
		this.alternativeTitles.update((prev) => {
			const next = [...prev];
			next[index].languageCode = lang;
			return next;
		});
	}

	async onSave(): Promise<void> {
		const bookDetail = this.book() as BookBasic & BookDetail;
		const currentAltTitles = this.alternativeTitles();
		const describe = (titles: AlternativeTitle[]) =>
			titles.map((t) => `${t.languageCode || ''}:${t.title}`).join('|');

		if (
			describe(currentAltTitles) ===
			describe(bookDetail.alternativeTitles || [])
		) {
			this.onCancel();
			return;
		}

		this.isSaving.set(true);
		await this.close()({
			id: this.book().id,
			data: {
				alternativeTitles: currentAltTitles.map((t, index) => ({
					...t,
					languageCode: t.languageCode === '' ? null : t.languageCode,
					rank: index,
				})),
			},
		});
		this.isSaving.set(false);
	}

	onCancel(): void {
		if (!this.isSaving()) this.close()(null);
	}
}
