import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	OnInit,
	output,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import {
	BookPageOptions,
	SensitiveContentResponse,
	TagResponse,
	TypeBook,
} from '@models/book.models';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SelectComponent } from '@ui/atoms/inputs/select/select.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import {
	RandomFilterModalComponent,
	RandomFilterResult,
} from '@ui/molecules/notification/custom-components/random-filter-modal/random-filter-modal.component';
import { MultiSelectTagsComponent } from '@ui/organisms/multi-select-tags/multi-select-tags.component';
import { debounceTime, Observable, Subject, tap } from 'rxjs';

interface ActiveFilter {
	id: string;
	label: string;
	type: string;
	value: string | TypeBook | number | undefined;
}

@Component({
	selector: 'app-book-filter',
	standalone: true,
	imports: [
		FormsModule,
		ButtonComponent,
		TextInputComponent,
		SelectComponent,
		IconsComponent,
		IconButtonComponent,
		MultiSelectTagsComponent,
	],
	templateUrl: './book-filter.component.html',
	styleUrl: './book-filter.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookFilterComponent implements OnInit {
	private tagsService = inject(TagsService);
	private sensitiveContentService = inject(SensitiveContentService);
	private notificationService = inject(NotificationService);
	private modalService = inject(ModalNotificationService);

	initialFilters = input<Partial<BookPageOptions>>();
	filtersChange = output<Partial<BookPageOptions>>();

	// Search
	searchValue = signal<string>('');

	// Lists
	availableTypes = Object.values(TypeBook).map((type) => ({
		id: type,
		name: type.toUpperCase(),
	}));

	// API Data
	availableTags = signal<TagResponse[]>([]);
	private allSensitiveContent = signal<SensitiveContentResponse[]>([]);

	availableSensitiveContent = computed(() => {
		const all = this.allSensitiveContent();
		const allowedNames = this.sensitiveContentService.allowContentSignal();

		const filtered = all.filter((c) => allowedNames.includes(c.name));

		// Adicionar categoria "safe" manualmente (não vem da API)
		const safeCategory: SensitiveContentResponse = {
			id: 'safe',
			name: 'safe',
		};

		return [safeCategory, ...filtered];
	});

	sortOptions = [
		{ value: 'createdAt|DESC', label: 'Mais Recente' },
		{ value: 'createdAt|ASC', label: 'Mais Antigo' },
		{ value: 'title|ASC', label: 'Título (A → Z)' },
		{ value: 'title|DESC', label: 'Título (Z → A)' },
		{ value: 'updatedAt|DESC', label: 'Atualização (Recente)' },
		{ value: 'updatedAt|ASC', label: 'Atualização (Antiga)' },
		{ value: 'publication|DESC', label: 'Publicação (Recente)' },
		{ value: 'publication|ASC', label: 'Publicação (Antiga)' },
	];

	publicationOperators = [
		{ value: 'lt', label: 'Antes de' },
		{ value: 'gt', label: 'Depois de' },
		{ value: 'eq', label: 'Em' },
		{ value: 'lte', label: 'Até' },
		{ value: 'gte', label: 'A partir de' },
	];

	includeLogicOptions = [
		{ value: 'or', label: 'Contém QUALQUER tag (Selecionadas)' },
		{ value: 'and', label: 'Contém TODAS as tags (Selecionadas)' },
	];

	excludeLogicOptions = [
		{ value: 'or', label: 'Não contém QUALQUER tag (Excluídas)' },
		{ value: 'and', label: 'Não contém TODAS as tags (Excluídas)' },
	];

	// Type filters
	selectedTypes = signal<TypeBook[]>([]);

	// Tag filters
	selectedTags = signal<string[]>([]);
	tagsLogic = signal<'and' | 'or'>('or');
	excludedTags = signal<string[]>([]);
	excludeTagsLogic = signal<'and' | 'or'>('or');

	// Sensitive Content filters
	selectedSensitiveContent = signal<string[]>([]);

	// Author filters
	selectedAuthors = signal<string[]>([]);
	authorsLogic = signal<'and' | 'or'>('or');

	// Publication filters
	publicationYear = signal<number | undefined>(undefined);
	publicationOperator = signal<'eq' | 'gt' | 'lt' | 'gte' | 'lte'>('lt');

	// Sorting
	orderBy = signal<'title' | 'createdAt' | 'updatedAt' | 'publication'>(
		'createdAt',
	);
	order = signal<'ASC' | 'DESC'>('DESC');

	// Valor composto para o select de ordenação (campo|direção)
	currentSort = signal<string>('createdAt|DESC');

	// UI state
	showAdvancedFilters = signal<boolean>(false);
	loadingTags = signal<boolean>(false);
	tagSearchQuery = signal<string>('');
	private pendingSensitiveNames = signal<string[]>([]);
	/** Filters in use when the panel was opened or last applied. */
	private appliedFilters = '';

	private searchSubject = new Subject<string>();

	constructor() {
		this.searchSubject
			.pipe(debounceTime(500), takeUntilDestroyed())
			.subscribe(() => {
				this.onSearch();
			});
	}

	displayTagsForComponent = computed(() => {
		const excludedGlobal = new Set(this.tagsService.excludedTagsSignal());
		return this.availableTags().filter((t) => !excludedGlobal.has(t.id));
	});

	displayTags = computed(() => {
		const query = this.tagSearchQuery().toLowerCase();
		const tags = this.displayTagsForComponent();

		if (!query) return tags.slice(0, 15);
		return tags
			.filter((tag) => tag.name.toLowerCase().includes(query))
			.slice(0, 15);
	});

	activeFilters = computed(() => {
		const filters: ActiveFilter[] = [];

		if (this.searchValue()) {
			filters.push({
				id: 'search',
				label: `Busca: ${this.searchValue()}`,
				type: 'search',
				value: this.searchValue(),
			});
		}

		for (const type of this.selectedTypes()) {
			filters.push({
				id: `type-${type}`,
				label: type.toUpperCase(),
				type: 'type',
				value: type,
			});
		}

		for (const tagId of this.selectedTags()) {
			const tag = this.availableTags().find((t) => t.id === tagId);
			if (tag) {
				filters.push({
					id: `tag-${tagId}`,
					label: `${tag.name} (${this.tagsLogic().toUpperCase()})`,
					type: 'tag',
					value: tagId,
				});
			}
		}

		for (const tagId of this.excludedTags()) {
			const tag = this.availableTags().find((t) => t.id === tagId);
			if (tag) {
				filters.push({
					id: `exclude-tag-${tagId}`,
					label: `Não: ${tag.name} (${this.excludeTagsLogic().toUpperCase()})`,
					type: 'excludeTag',
					value: tagId,
				});
			}
		}

		for (const id of this.selectedSensitiveContent()) {
			const content = this.availableSensitiveContent().find(
				(c) => c.id === id,
			);
			if (content) {
				filters.push({
					id: `sensitive-${id}`,
					label: content.name,
					type: 'sensitive',
					value: id,
				});
			}
		}

		if (this.publicationYear()) {
			const operatorLabel = this.publicationOperators.find(
				(o) => o.value === this.publicationOperator(),
			)?.label;
			filters.push({
				id: 'publication',
				label: `Ano: ${operatorLabel} ${this.publicationYear()}`,
				type: 'publication',
				value: this.publicationYear(),
			});
		}

		for (const authorId of this.selectedAuthors()) {
			filters.push({
				id: `author-${authorId}`,
				label: `Autor ID: ${authorId} (${this.authorsLogic().toUpperCase()})`,
				type: 'author',
				value: authorId,
			});
		}

		return filters;
	});

	ngOnInit() {
		const initial = this.initialFilters();
		if (initial) {
			this.loadFilters(initial);
		}
		this.fetchData();
	}

	private fetchData() {
		this.sensitiveContentService
			.getSensitiveContent()
			.subscribe((content) => {
				this.allSensitiveContent.set(content);

				// Reconcile pending sensitive names (if any) to IDs
				const pending = this.pendingSensitiveNames();
				if (pending.length > 0) {
					// Use availableSensitiveContent() instead of manual filtering
					const available = this.availableSensitiveContent();
					const ids = available
						.filter((c) => pending.includes(c.name))
						.map((c) => c.id);
					this.selectedSensitiveContent.set(ids);
					this.pendingSensitiveNames.set([]); // Clear pending
				}

				// Load tags after we have the sensitive content names mapping
				this.fetchTags();
			});
	}

	private getTagsObservable(): Observable<TagResponse[]> {
		this.loadingTags.set(true);

		const selectedIds = this.selectedSensitiveContent();
		let sensitiveContent: string[];

		if (selectedIds.length > 0) {
			// Map selected IDs to their names for the API call
			sensitiveContent = this.availableSensitiveContent()
				.filter((content) => selectedIds.includes(content.id))
				.map((content) => content.name);
		} else {
			// If nothing selected, use ALL available (allowed) sensitive content
			sensitiveContent = this.availableSensitiveContent().map(
				(content) => content.name,
			);
		}

		return this.tagsService.getTags({ sensitiveContent }).pipe(
			tap({
				next: (tags) => {
					this.availableTags.set(tags);
					this.loadingTags.set(false);

					// Clean up selected and excluded tags that are no longer available
					const availableIds = new Set(tags.map((t) => t.id));

					const currentSelected = this.selectedTags();
					const filteredSelected = currentSelected.filter((id) =>
						availableIds.has(id),
					);

					if (currentSelected.length !== filteredSelected.length) {
						this.selectedTags.set(filteredSelected);
					}

					const currentExcluded = this.excludedTags();
					const filteredExcluded = currentExcluded.filter((id) =>
						availableIds.has(id),
					);

					if (currentExcluded.length !== filteredExcluded.length) {
						this.excludedTags.set(filteredExcluded);
					}
				},
				error: () => {
					this.loadingTags.set(false);
				},
			}),
		);
	}

	private fetchTags() {
		this.getTagsObservable().subscribe();
	}

	private loadFilters(filters: Partial<BookPageOptions>) {
		if (filters.search) this.searchValue.set(filters.search);
		if (filters.type) this.selectedTypes.set(filters.type);
		if (filters.tags) this.selectedTags.set(filters.tags);
		if (filters.tagsLogic) this.tagsLogic.set(filters.tagsLogic);
		if (filters.excludeTags) this.excludedTags.set(filters.excludeTags);
		if (filters.excludeTagsLogic)
			this.excludeTagsLogic.set(filters.excludeTagsLogic);
		if (filters.authors) this.selectedAuthors.set(filters.authors);
		if (filters.authorsLogic) this.authorsLogic.set(filters.authorsLogic);
		if (filters.publication) this.publicationYear.set(filters.publication);
		if (filters.publicationOperator)
			this.publicationOperator.set(filters.publicationOperator);
		if (filters.orderBy) this.orderBy.set(filters.orderBy);
		if (filters.order) this.order.set(filters.order);
		if (filters.orderBy || filters.order) {
			const field = filters.orderBy ?? this.orderBy();
			const dir = filters.order ?? this.order();
			this.currentSort.set(`${field}|${dir}`);
		}
		if (filters.sensitiveContent) {
			this.pendingSensitiveNames.set(filters.sensitiveContent);
		}
	}

	removeFilter(filter: ActiveFilter) {
		if (filter.type === 'search') {
			this.searchValue.set('');
		} else if (filter.type === 'type') {
			this.selectedTypes.update((types) =>
				types.filter((t) => t !== filter.value),
			);
		} else if (filter.type === 'tag') {
			this.selectedTags.update((tags) =>
				tags.filter((t) => t !== filter.value),
			);
		} else if (filter.type === 'excludeTag') {
			this.excludedTags.update((tags) =>
				tags.filter((t) => t !== filter.value),
			);
		} else if (filter.type === 'sensitive') {
			this.selectedSensitiveContent.update((content) =>
				content.filter((c) => c !== filter.value),
			);
			this.fetchTags();
		} else if (filter.type === 'publication') {
			this.publicationYear.set(undefined);
		} else if (filter.type === 'author') {
			this.selectedAuthors.update((authors) =>
				authors.filter((a) => a !== filter.value),
			);
		}
		this.emitFilters();
	}

	onSearch() {
		this.emitFilters();
	}

	onSearchClick = () => {
		this.onSearch();
	};

	onSearchInput(value: string) {
		this.searchValue.set(value);
		this.searchSubject.next(value);
	}

	toggleType(type: TypeBook) {
		this.selectedTypes.update((types) => {
			if (types.includes(type)) {
				return types.filter((t) => t !== type);
			}
			return [...types, type];
		});
	}

	toggleTag(tagId: string) {
		if (this.selectedTags().includes(tagId)) {
			// Move from Selected to Excluded
			this.selectedTags.update((tags) => tags.filter((t) => t !== tagId));
			this.excludedTags.update((tags) => [...tags, tagId]);
		} else if (this.excludedTags().includes(tagId)) {
			// Move from Excluded to None
			this.excludedTags.update((tags) => tags.filter((t) => t !== tagId));
		} else {
			// Move from None to Selected
			this.selectedTags.update((tags) => [...tags, tagId]);
		}
	}

	toggleSensitiveContent(id: string) {
		this.selectedSensitiveContent.update((content) => {
			if (content.includes(id)) {
				return content.filter((c) => c !== id);
			}
			return [...content, id];
		});
		this.fetchTags();
	}

	isTypeSelected(type: TypeBook): boolean {
		return this.selectedTypes().includes(type);
	}

	isTagSelected(tagId: string): boolean {
		return this.selectedTags().includes(tagId);
	}

	isTagExcluded(tagId: string): boolean {
		return this.excludedTags().includes(tagId);
	}

	isSensitiveContentSelected(id: string): boolean {
		return this.selectedSensitiveContent().includes(id);
	}

	onSensitiveContentChange(newIds: string[]) {
		this.selectedSensitiveContent.set(newIds);
		this.fetchTags();
	}

	onPublicationOperatorChange(value: string) {
		this.publicationOperator.set(
			value as 'eq' | 'gt' | 'lt' | 'gte' | 'lte',
		);
	}

	onPublicationYearChange(value: string) {
		const year = Number.parseInt(value, 10);
		if (!Number.isNaN(year)) {
			this.publicationYear.set(year);
		} else {
			this.publicationYear.set(undefined);
		}
	}

	onSortChange(value: string) {
		const [field, direction] = value.split('|') as [
			'title' | 'createdAt' | 'updatedAt' | 'publication',
			'ASC' | 'DESC',
		];
		this.orderBy.set(field);
		this.order.set(direction);
		this.currentSort.set(value);
		this.emitFilters();
	}

	onTagsLogicChange(value: string) {
		this.tagsLogic.set(value as 'and' | 'or');
	}

	onExcludeTagsLogicChange(value: string) {
		this.excludeTagsLogic.set(value as 'and' | 'or');
	}

	clearSearch() {
		this.searchValue.set('');
		this.emitFilters();
	}

	clearAllFilters() {
		this.searchValue.set('');
		this.selectedTypes.set([]);
		this.selectedTags.set([]);
		this.excludedTags.set([]);
		this.selectedSensitiveContent.set([]);
		this.selectedAuthors.set([]);
		this.publicationYear.set(undefined);
		this.orderBy.set('createdAt');
		this.order.set('DESC');
		this.currentSort.set('createdAt|DESC');
		this.emitFilters();
		this.fetchTags(); // Reset tags to default
	}

	toggleAdvancedFilters() {
		const wasOpen = this.showAdvancedFilters();
		this.showAdvancedFilters.set(!wasOpen);

		if (!wasOpen) {
			this.appliedFilters = JSON.stringify(this.buildFilters());
		} else if (
			JSON.stringify(this.buildFilters()) !== this.appliedFilters
		) {
			this.emitFilters();
		}
	}

	applyFilters() {
		this.emitFilters();
	}

	private buildFilters(): Partial<BookPageOptions> {
		const filters: Partial<BookPageOptions> = {};

		if (this.searchValue()) filters.search = this.searchValue();
		if (this.selectedTypes().length > 0)
			filters.type = this.selectedTypes();
		if (this.selectedTags().length > 0) {
			filters.tags = this.selectedTags();
			filters.tagsLogic = this.tagsLogic();
		}

		// Ensure global exclusions are always included in the emission
		const globalExcluded = this.tagsService.excludedTagsSignal();
		const currentExcluded = this.excludedTags();
		const allExcluded = Array.from(
			new Set([...currentExcluded, ...globalExcluded]),
		);

		if (allExcluded.length > 0) {
			filters.excludeTags = allExcluded;
			filters.excludeTagsLogic = this.excludeTagsLogic();
		}

		if (this.selectedAuthors().length > 0) {
			filters.authors = this.selectedAuthors();
			filters.authorsLogic = this.authorsLogic();
		}
		if (this.publicationYear()) {
			filters.publication = this.publicationYear();
			filters.publicationOperator = this.publicationOperator();
		}

		if (this.selectedSensitiveContent().length > 0) {
			// Map IDs back to Names for emission
			filters.sensitiveContent = this.availableSensitiveContent()
				.filter((c) => this.selectedSensitiveContent().includes(c.id))
				.map((c) => c.name);
		}

		filters.orderBy = this.orderBy();
		filters.order = this.order();

		return filters;
	}

	private emitFilters(randomBook = false) {
		const filters = this.buildFilters();
		if (randomBook) {
			// The draw has no default of its own that includes the safe books.
			filters.sensitiveContent ??= this.availableSensitiveContent().map(
				(c) => c.name,
			);
		} else {
			this.appliedFilters = JSON.stringify(filters);
		}
		this.filtersChange.emit({ ...filters, random: randomBook });
	}

	hasActiveFilters(): boolean {
		return (
			this.searchValue() !== '' ||
			this.selectedTypes().length > 0 ||
			this.selectedTags().length > 0 ||
			this.excludedTags().length > 0 ||
			this.selectedAuthors().length > 0 ||
			this.publicationYear() !== undefined ||
			this.selectedSensitiveContent().length > 0
		);
	}

	goToRandomBook() {
		this.emitFilters(true);
	}

	openRandomFiltersModal() {
		this.notificationService.notify({
			message: '',
			level: 'critical',
			title: 'Sortear filtros',
			component: RandomFilterModalComponent,
			closeButton: false,
			componentData: {
				close: (result: RandomFilterResult | null) => {
					this.modalService.close();
					if (result) {
						this.generateRandomFilters(result);
					}
				},
			},
			useBackdrop: true,
			backdropOpacity: 0.5,
		});
	}

	private generateRandomFilters(config: RandomFilterResult) {
		// 1. Reset everything manually
		this.searchValue.set('');
		this.selectedTypes.set([]);
		this.selectedTags.set([]);
		this.excludedTags.set([]);
		this.selectedSensitiveContent.set([]);
		this.selectedAuthors.set([]);
		this.publicationYear.set(undefined);

		// 2. Random Types
		if (config.types && this.availableTypes.length > 0) {
			const randomType =
				this.availableTypes[
					Math.floor(Math.random() * this.availableTypes.length)
				];
			this.selectedTypes.set([randomType.id]);
		}

		// 3. Random Sensitive Content
		if (config.sensitive && this.availableSensitiveContent().length > 0) {
			const randomContent =
				this.availableSensitiveContent()[
					Math.floor(
						Math.random() * this.availableSensitiveContent().length,
					)
				];
			this.selectedSensitiveContent.set([randomContent.id]);
		}

		// 4. Fetch Tags (based on new sensitive content) AND THEN Randomize Tags
		this.getTagsObservable().subscribe((tags) => {
			if (config.tags && tags.length > 0) {
				const count = Math.floor(Math.random() * 3) + 1;
				const shuffled = [...tags].sort(() => 0.5 - Math.random());
				const randomTags = shuffled.slice(0, count).map((t) => t.id);
				this.selectedTags.set(randomTags);
				this.tagsLogic.set('or');
			}
			// 5. Emit
			this.emitFilters();
		});
	}
}
