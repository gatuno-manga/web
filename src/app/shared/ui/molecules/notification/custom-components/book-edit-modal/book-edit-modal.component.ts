import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	inject,
	input,
	model,
	OnInit,
	signal,
	viewChildren,
} from '@angular/core';
import {
	FormBuilder,
	FormGroup,
	FormsModule,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { NotificationService } from '@core/services/notification/notification.service';
import { AuthorsService } from '@features/books/services/authors.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import {
	Author,
	BookBasic,
	BookDetail,
	LocalizedDescription,
	SensitiveContentResponse,
	TypeBook,
	tag,
	UpdateBookDto,
} from '@models/book.models';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import { TextAreaComponent } from '@ui/atoms/inputs/text-area/text-area.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { MultiSelectTagsComponent } from '@ui/organisms/multi-select-tags/multi-select-tags.component';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { LANGUAGE_OPTIONS } from '../language-options';
import { SortableListComponent } from '../sortable-list/sortable-list.component';
import { SourceListComponent } from '../source-list/source-list.component';

const TABS = ['Básico', 'Sinopses', 'Categorias', 'Links'] as const;

const TYPE_LABELS: Record<TypeBook, string> = {
	[TypeBook.MANGA]: 'Mangá',
	[TypeBook.MANHWA]: 'Manhwa',
	[TypeBook.MANHUA]: 'Manhua',
	[TypeBook.COMIC]: 'Quadrinho',
	[TypeBook.NOVEL]: 'Novel',
	[TypeBook.OTHER]: 'Outro',
};

export interface BookEditSaveEvent {
	id: string;
	data: UpdateBookDto;
}

@Component({
	selector: 'app-book-edit-modal',
	imports: [
		FormsModule,
		ReactiveFormsModule,
		ButtonComponent,
		TextInputComponent,
		TextAreaComponent,
		SelectComponent,
		MultiSelectTagsComponent,
		SortableListComponent,
		SourceListComponent,
	],
	templateUrl: './book-edit-modal.component.html',
	styleUrl: './book-edit-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookEditModalComponent implements OnInit {
	book = input.required<BookBasic>();
	/** The dialog waits for the returned promise, and stays open if nobody closes it. */
	close =
		input.required<(result: BookEditSaveEvent | null) => Promise<void>>();

	protected readonly tabs = TABS;
	activeTab = signal<(typeof TABS)[number]>('Básico');
	private tabButtons =
		viewChildren<ElementRef<HTMLButtonElement>>('tabButton');
	private activeTabButton = computed(
		() => this.tabButtons()[TABS.indexOf(this.activeTab())]?.nativeElement,
	);
	protected underline = signal<{ left: number; width: number } | null>(null);

	private fb = inject(FormBuilder);
	private tagsService = inject(TagsService);
	private authorsService = inject(AuthorsService);
	private sensitiveContentService = inject(SensitiveContentService);
	private notificationService = inject(NotificationService);

	editForm!: FormGroup;
	isLoading = signal(true);
	isSaving = signal(false);

	// Multi-value fields managed with signals for easier UI binding and reordering
	localizedDescriptions = signal<LocalizedDescription[]>([]);
	searchTerms = signal<string[]>([]);
	originalUrls = signal<string[]>([]);
	newSearchTerm = signal('');

	// Master lists for selection
	availableTags = signal<tag[]>([]);
	availableAuthors = signal<Author[]>([]);
	availableSensitive = signal<SensitiveContentResponse[]>([]);

	// Selected IDs (Refactored to model signals for MultiSelectTags compatibility)
	selectedTagIds = model<string[]>([]);
	selectedAuthorIds = model<string[]>([]);
	selectedSensitiveIds = model<string[]>([]);

	bookTypes = Object.values(TypeBook).map((type) => ({
		value: type,
		label: TYPE_LABELS[type],
	}));
	languageOptions = LANGUAGE_OPTIONS;

	protected synopsisName = (_: LocalizedDescription, index: number) =>
		`sinopse ${index + 1}`;
	protected termName = (term: string) => term;

	constructor() {
		afterRenderEffect(() => {
			const button = this.activeTabButton();
			if (!button) return;
			this.underline.set({
				left: button.offsetLeft,
				width: button.offsetWidth,
			});
		});
	}

	ngOnInit(): void {
		this.initForm();
		this.loadMasterData();
	}

	private initForm(): void {
		const bookDetail = this.book() as BookBasic & BookDetail;
		const b = this.book();

		this.editForm = this.fb.group({
			title: [b.title, [Validators.required, Validators.maxLength(300)]],
			publication: [
				b.publication,
				[Validators.min(1900), Validators.max(2100)],
			],
			type: [b.type || TypeBook.OTHER],
			originalLanguageCode: [b.originalLanguageCode || ''],
		});

		// Copies: the rows are edited in place, and the book must stay as it was
		// for `onSave` to see what changed.
		this.localizedDescriptions.set(
			(bookDetail.localizedDescriptions || []).map((description) => ({
				...description,
			})),
		);
		if (this.localizedDescriptions().length === 0 && b.description) {
			this.localizedDescriptions.set([
				{
					description: b.description,
					languageCode: b.originalLanguageCode || '',
				},
			]);
		}

		this.searchTerms.set([...(bookDetail.searchTerms || [])]);
		this.originalUrls.set([...(bookDetail.originalUrl || [])]);

		this.selectedTagIds.set(b.tags.map((t) => t.id));
		this.selectedAuthorIds.set(b.authors.map((a) => a.id));
		this.selectedSensitiveIds.set(b.sensitiveContent.map((s) => s.id));
	}

	private loadMasterData(): void {
		forkJoin({
			tags: this.tagsService.getAllTags().pipe(
				map((res) => this.unwrapData(res)),
				catchError((err) => {
					console.warn('Error loading tags:', err);
					return of([]);
				}),
			),
			authors: this.authorsService.getAll().pipe(
				map((res) => this.unwrapData(res)),
				catchError((err) => {
					console.warn('Error loading authors:', err);
					return of([]);
				}),
			),
			sensitive: this.sensitiveContentService.getSensitiveContent().pipe(
				map((res) => this.unwrapData(res)),
				catchError((err) => {
					console.warn('Error loading sensitive content:', err);
					return of([]);
				}),
			),
		}).subscribe({
			next: (data) => {
				this.availableTags.set(data.tags as tag[]);
				this.availableAuthors.set(data.authors as Author[]);
				this.availableSensitive.set(
					data.sensitive as SensitiveContentResponse[],
				);
				this.isLoading.set(false);
			},
			error: (err) => {
				console.error('Critical error loading book edit data:', err);
				this.isLoading.set(false);
			},
		});
	}

	private unwrapData<T>(res: T | { data: T }): T {
		if (res && typeof res === 'object' && 'data' in res) {
			return (res as { data: T }).data;
		}
		return res as T;
	}

	selectTabWithKeyboard(event: Event, step: 1 | -1): void {
		event.preventDefault();
		const index = TABS.indexOf(this.activeTab()) + step;
		this.activeTab.set(TABS[(index + TABS.length) % TABS.length]);
		this.activeTabButton()?.focus();
	}

	// --- Multilingual Synopses Management ---
	addLocalizedDescription(): void {
		this.localizedDescriptions.update((prev) => [
			...prev,
			{ description: '', languageCode: '', rank: prev.length },
		]);
	}

	updateLocalizedDescriptionText(index: number, text: string): void {
		this.localizedDescriptions.update((prev) => {
			const next = [...prev];
			next[index].description = text;
			return next;
		});
	}

	updateLocalizedDescriptionLang(index: number, lang: string): void {
		this.localizedDescriptions.update((prev) => {
			const next = [...prev];
			next[index].languageCode = lang;
			return next;
		});
	}

	// --- Search Terms Management ---
	addSearchTerm(): void {
		const val = this.newSearchTerm().trim();
		if (val && !this.searchTerms().includes(val)) {
			this.searchTerms.update((prev) => [...prev, val]);
			this.newSearchTerm.set('');
		}
	}

	// --- Dynamic Creation ---
	onCreateTag(name: string): void {
		const newId = `temp-${Date.now()}`;
		this.availableTags.update((prev) => [...prev, { id: newId, name }]);
		this.selectedTagIds.update((prev) => [...prev, newId]);
	}

	onCreateAuthor(name: string): void {
		const newId = `temp-${Date.now()}`;
		this.availableAuthors.update((prev) => [...prev, { id: newId, name }]);
		this.selectedAuthorIds.update((prev) => [...prev, newId]);
	}

	onCreateSensitive(name: string): void {
		const newId = `temp-${Date.now()}`;
		this.availableSensitive.update((prev) => [
			...prev,
			{ id: newId, name },
		]);
		this.selectedSensitiveIds.update((prev) => [...prev, newId]);
	}

	// --- Action Handlers ---
	async onSave(): Promise<void> {
		if (this.editForm.invalid) {
			this.editForm.markAllAsTouched();
			this.activeTab.set('Básico');
			return;
		}

		const formValues = this.editForm.value;
		const updatedData: UpdateBookDto = {};
		const bookDetail = this.book() as BookBasic & BookDetail;
		const b = this.book();

		// Basic fields delta
		if (formValues.title !== b.title) updatedData.title = formValues.title;
		// The field gives text back, and the API only takes a number.
		const publication = Number(formValues.publication) || undefined;
		if (publication && publication !== b.publication)
			updatedData.publication = publication;
		if (formValues.type !== b.type) updatedData.type = formValues.type;
		if (formValues.originalLanguageCode !== (b.originalLanguageCode || ''))
			updatedData.originalLanguageCode =
				formValues.originalLanguageCode === ''
					? null
					: formValues.originalLanguageCode;

		// Array fields delta (deep compare simplified)
		const currentLocDesc = this.localizedDescriptions().map((d, index) => ({
			...d,
			rank: index,
		}));
		const originalLocDesc = bookDetail.localizedDescriptions || [];

		const currentLocDescMapped = currentLocDesc
			.map(
				(d: LocalizedDescription) =>
					`${d.languageCode}:${d.description}`,
			)
			.join('|');
		const originalLocDescMapped = originalLocDesc
			.map(
				(d: LocalizedDescription) =>
					`${d.languageCode}:${d.description}`,
			)
			.join('|');

		if (
			currentLocDescMapped !== originalLocDescMapped ||
			currentLocDesc.length !== originalLocDesc.length
		) {
			updatedData.localizedDescriptions = currentLocDesc;
			// Atualiza a description principal se houver sinopses para manter compatibilidade
			if (currentLocDesc.length > 0) {
				updatedData.description = currentLocDesc[0].description;
			}
		}

		const currentSearchTerms = this.searchTerms();
		const originalSearchTerms = bookDetail.searchTerms || [];
		if (
			JSON.stringify(currentSearchTerms) !==
			JSON.stringify(originalSearchTerms)
		) {
			updatedData.searchTerms = currentSearchTerms;
		}

		const currentUrls = this.originalUrls();
		const originalUrls = bookDetail.originalUrl || [];
		if (JSON.stringify(currentUrls) !== JSON.stringify(originalUrls)) {
			updatedData.originalUrl = currentUrls;
		}

		// Categorization delta (compare sets of IDs)
		const currentTagIds = Array.from(this.selectedTagIds());
		const originalTagIds = b.tags.map((t) => t.id);
		if (
			JSON.stringify(currentTagIds.sort()) !==
			JSON.stringify(originalTagIds.sort())
		) {
			// Convert IDs back to names for the backend
			updatedData.tags = currentTagIds
				.map(
					(id) =>
						this.availableTags().find((t) => t.id === id)?.name ||
						'',
				)
				.filter((n) => !!n);
		}

		const currentAuthorIds = Array.from(this.selectedAuthorIds());
		const originalAuthorIds = b.authors.map((a) => a.id);
		if (
			JSON.stringify(currentAuthorIds.sort()) !==
			JSON.stringify(originalAuthorIds.sort())
		) {
			// Convert IDs back to {name} objects for the backend
			updatedData.authors = currentAuthorIds
				.map((id) => {
					const author = this.availableAuthors().find(
						(a) => a.id === id,
					);
					return { name: author?.name || '' };
				})
				.filter((a) => !!a.name);
		}

		const currentSensitiveIds = Array.from(this.selectedSensitiveIds());
		const originalSensitiveIds = b.sensitiveContent.map((s) => s.id);
		if (
			JSON.stringify(currentSensitiveIds.sort()) !==
			JSON.stringify(originalSensitiveIds.sort())
		) {
			// Convert IDs back to names for the backend
			updatedData.sensitiveContent = currentSensitiveIds
				.map(
					(id) =>
						this.availableSensitive().find((s) => s.id === id)
							?.name || '',
				)
				.filter((n) => !!n);
		}

		if (Object.keys(updatedData).length === 0) {
			this.notificationService.info('Nenhuma alteração detectada.');
			this.onCancel();
			return;
		}

		this.isSaving.set(true);
		await this.close()({ id: b.id, data: updatedData });
		this.isSaving.set(false);
	}

	onCancel(): void {
		if (!this.isSaving()) this.close()(null);
	}
}
