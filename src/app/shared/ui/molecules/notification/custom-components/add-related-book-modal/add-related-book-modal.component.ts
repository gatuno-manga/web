import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	Injector,
	inject,
	input,
	OnInit,
	signal,
	viewChild,
} from '@angular/core';
import {
	FormBuilder,
	FormsModule,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { NotificationService } from '@core/services/notification/notification.service';
import { BookService } from '@features/books/services/book.service';
import { BookRelationshipService } from '@features/books/services/book-relationship.service';
import { BookList } from '@models/book.models';
import {
	CreateBookRelationshipDto,
	RelationType,
} from '@models/book-relationship.models';
import { coverForWidth } from '@shared/utils/cover-size';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { CheckboxComponent } from '@ui/atoms/inputs/checkbox/checkbox.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import {
	catchError,
	debounceTime,
	distinctUntilChanged,
	of,
	Subject,
	switchMap,
} from 'rxjs';

@Component({
	selector: 'app-add-related-book-modal',
	imports: [
		FormsModule,
		ReactiveFormsModule,
		IconButtonComponent,
		ButtonComponent,
		TextInputComponent,
		SelectComponent,
		CheckboxComponent,
		ImageFallbackDirective,
	],
	templateUrl: './add-related-book-modal.component.html',
	styleUrl: './add-related-book-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddRelatedBookModalComponent implements OnInit {
	private readonly fb = inject(FormBuilder);
	private readonly relationshipService = inject(BookRelationshipService);
	private readonly bookService = inject(BookService);
	private readonly notificationService = inject(NotificationService);

	private readonly injector = inject(Injector);
	private readonly searchInput = viewChild(TextInputComponent);
	private readonly clearButton = viewChild(IconButtonComponent);

	sourceBookId = input.required<string>();
	close = input.required<(success: boolean) => void>();

	form = this.fb.group({
		targetBookId: ['', Validators.required],
		relationType: ['sequence' as RelationType, Validators.required],
		isBidirectional: [true],
	});

	relationTypes: { value: RelationType; label: string }[] = [
		{ value: 'sequence', label: 'Sequência' },
		{ value: 'spin-off', label: 'Spin-off' },
		{ value: 'doujinshi', label: 'Doujinshi' },
		{ value: 'same-franchise', label: 'Mesma franquia' },
		{ value: 'related', label: 'Relacionado' },
		{ value: 'adaptation', label: 'Adaptação' },
		{ value: 'crossover', label: 'Crossover' },
	];

	searchQuery = new Subject<string>();
	query = signal('');
	searchResults = signal<BookList[]>([]);
	isSearching = signal(false);
	private hasSearched = signal(false);
	protected notFound = computed(
		() =>
			this.hasSearched() &&
			!this.isSearching() &&
			this.searchResults().length === 0,
	);
	selectedBook = signal<BookList | null>(null);
	isSubmitting = signal(false);

	ngOnInit() {
		this.searchQuery
			.pipe(
				debounceTime(300),
				distinctUntilChanged(),
				switchMap((query) => {
					const isLongEnough = query.trim().length >= 3;
					this.hasSearched.set(isLongEnough);
					this.isSearching.set(isLongEnough);
					if (!isLongEnough) return of({ data: [] });
					return this.bookService
						.getBooks({ search: query, limit: 10 })
						.pipe(
							catchError((err) => {
								console.error('Error searching books:', err);
								return of({ data: [] });
							}),
						);
				}),
			)
			.subscribe({
				next: (res) => {
					// Filtrar o próprio livro da lista de resultados
					const filtered = res.data.filter(
						(b) => b.id !== this.sourceBookId(),
					);
					this.searchResults.set(filtered);
					this.isSearching.set(false);
				},
			});
	}

	onSearchChange(query: string) {
		this.query.set(query);
		this.searchQuery.next(query);
	}

	selectBook(book: BookList) {
		this.selectedBook.set(book);
		this.form.patchValue({ targetBookId: book.id });
		this.focusAfterRender(() => this.clearButton());
	}

	clearSelection() {
		this.selectedBook.set(null);
		this.form.patchValue({ targetBookId: '' });
		this.focusAfterRender(() => this.searchInput()?.getInputElement());
	}

	/** The control that was clicked is gone, and the focus must stay in the dialog. */
	private focusAfterRender(
		target: () => { focus(): void } | null | undefined,
	): void {
		afterNextRender(() => target()?.focus(), { injector: this.injector });
	}

	/** Twice the 32px it takes, for dense screens. */
	protected thumbnail(book: BookList): string {
		return coverForWidth(book.cover, book.coverVariants, 64);
	}

	onClose() {
		if (!this.isSubmitting()) this.close()(false);
	}

	submit() {
		if (this.form.invalid) return;

		this.isSubmitting.set(true);
		const data = this.form.getRawValue() as CreateBookRelationshipDto;

		this.relationshipService
			.createRelationship(this.sourceBookId(), data)
			.subscribe({
				next: () => {
					this.notificationService.success(
						'Relacionamento adicionado com sucesso!',
					);
					this.isSubmitting.set(false);
					this.close()(true);
				},
				error: (err) => {
					console.error('Erro ao adicionar relacionamento:', err);
					this.notificationService.error(
						'Ocorreu um erro ao adicionar o relacionamento.',
					);
					this.isSubmitting.set(false);
				},
			});
	}
}
