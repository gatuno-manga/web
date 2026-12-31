import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	Injector,
	inject,
	input,
	OnInit,
	signal,
	viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CollectionService } from '@features/books/services/collection.service';
import { LibraryCollection } from '@models/collection.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';

@Component({
	selector: 'app-add-to-collection-modal',
	imports: [
		IconsComponent,
		ButtonComponent,
		FormsModule,
		TextInputComponent,
		ImageFallbackDirective,
	],
	templateUrl: './add-to-collection-modal.component.html',
	styleUrl: './add-to-collection-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddToCollectionModalComponent implements OnInit {
	private readonly collectionService = inject(CollectionService);
	private readonly injector = inject(Injector);

	bookId = input.required<string>();
	bookTitle = input.required<string>();
	close = input.required<() => void>();

	collections = signal<LibraryCollection[]>([]);
	isLoading = signal(true);
	isCreating = signal(false);
	isSubmitting = signal(false);
	newCollectionTitle = signal('');
	error = signal('');

	/** Collections waiting for the server to take the book. */
	pending = signal<ReadonlySet<string>>(new Set());

	private titleInput = viewChild(TextInputComponent);
	private createButton = viewChild('createButton', { read: ElementRef });

	ngOnInit() {
		this.collectionService.getLibrary().subscribe({
			next: (collections) => {
				this.collections.set(
					collections.filter(({ isFavorites }) => !isFavorites),
				);
				this.isLoading.set(false);
			},
			error: () => {
				this.isLoading.set(false);
				this.error.set('Não foi possível carregar as suas coleções.');
			},
		});
	}

	addToCollection(collection: LibraryCollection) {
		const { id } = collection;
		if (this.pending().has(id) || this.isBookInCollection(collection)) {
			return;
		}

		this.error.set('');
		this.pending.update((ids) => new Set(ids).add(id));
		this.collectionService
			.addBookToCollection(id, { bookId: this.bookId() })
			.subscribe({
				next: () => {
					this.stopPending(id);
					this.collections.update((collections) =>
						collections.map((c) =>
							c.id === id
								? {
										...c,
										bookIds: [...c.bookIds, this.bookId()],
									}
								: c,
						),
					);
				},
				error: (err) => {
					console.error('Erro ao adicionar livro à coleção:', err);
					this.stopPending(id);
					this.error.set(
						`Não foi possível adicionar a “${collection.title}”. Tente de novo.`,
					);
				},
			});
	}

	private stopPending(id: string) {
		this.pending.update((ids) => {
			const next = new Set(ids);
			next.delete(id);
			return next;
		});
	}

	isBookInCollection(collection: LibraryCollection): boolean {
		return collection.bookIds.includes(this.bookId());
	}

	startCreating() {
		this.error.set('');
		this.newCollectionTitle.set('');
		this.isCreating.set(true);
		this.focusAfterRender(() => this.titleInput()?.getInputElement());
	}

	stopCreating() {
		this.isCreating.set(false);
		this.focusAfterRender(() =>
			this.createButton()?.nativeElement.querySelector('button'),
		);
	}

	onEscape() {
		if (this.isCreating()) this.stopCreating();
		else this.close()();
	}

	createCollection() {
		const title = this.newCollectionTitle().trim();
		if (!title || this.isSubmitting()) return;

		this.error.set('');
		this.isSubmitting.set(true);
		this.collectionService
			.createCollection({ title, description: '' })
			.subscribe({
				next: ({ id }) => {
					const collection: LibraryCollection = {
						id,
						title,
						isPublic: false,
						bookIds: [],
						covers: [],
					};
					this.collections.update((all) => [collection, ...all]);
					this.isSubmitting.set(false);
					this.stopCreating();
					this.addToCollection(collection);
				},
				error: (err) => {
					console.error('Erro ao criar coleção:', err);
					this.isSubmitting.set(false);
					this.error.set(
						'Não foi possível criar a coleção. Tente de novo.',
					);
				},
			});
	}

	private focusAfterRender(
		element: () => HTMLElement | null | undefined,
	): void {
		afterNextRender(() => element()?.focus(), { injector: this.injector });
	}
}
