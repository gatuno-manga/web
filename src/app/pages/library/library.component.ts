import { Location } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, UrlTree } from '@angular/router';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';
import { WINDOW } from '@core/tokens/window.token';
import { CollectionCardComponent } from '@features/books/components/collection-card/collection-card.component';
import { CollectionViewComponent } from '@features/books/components/collection-view/collection-view.component';
import { CollectionService } from '@features/books/services/collection.service';
import { BookList } from '@models/book.models';
import { LibraryCollection } from '@models/collection.models';
import { ContextMenuItem } from '@models/context-menu.models';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import {
	CollectionEditData,
	CollectionEditModalComponent,
} from '@ui/molecules/notification/custom-components/collection-edit-modal/collection-edit-modal.component';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import {
	catchError,
	combineLatest,
	firstValueFrom,
	map,
	of,
	Subject,
	startWith,
	switchMap,
} from 'rxjs';

const COLLECTION_PARAM = 'collection';
const MENU_WIDTH = 180;
const MENU_GAP = 8;

interface OpenBooks {
	/** Of the request, to tell the books of another collection apart. */
	ids: string[] | null;
	books: BookList[];
	failed: boolean;
}

@Component({
	selector: 'app-library',
	imports: [
		ButtonComponent,
		CollectionCardComponent,
		CollectionViewComponent,
		IconButtonComponent,
	],
	templateUrl: './library.component.html',
	styleUrl: './library.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryComponent {
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly location = inject(Location);
	private readonly window = inject(WINDOW);
	private readonly contextMenuService = inject(ContextMenuService);
	private readonly modalService = inject(ModalNotificationService);
	private readonly notificationService = inject(NotificationService);
	private readonly collectionService = inject(CollectionService);
	private readonly retries = new Subject<void>();
	private readonly bookRetries = new Subject<void>();

	/** Null while the library loads. */
	protected readonly collections = signal<LibraryCollection[] | null>(null);
	protected readonly hasError = signal(false);
	protected readonly deletingId = signal<string | null>(null);
	protected readonly placeholders = Array.from({ length: 7 }, (_, i) => i);

	private readonly openId = signal<string | null>(null);
	protected readonly isOpen = computed(
		() =>
			this.openId() !== null &&
			(!this.collections() || this.openCollection() !== null),
	);
	protected readonly openCollection = computed(
		() =>
			this.collections()?.find(({ id }) => id === this.openId()) ?? null,
	);

	protected readonly cards = computed(() =>
		(this.collections() ?? []).map((collection) => ({
			...collection,
			link: this.linkTo(collection.id),
		})),
	);
	protected readonly hasOnlyFavorites = computed(
		() =>
			this.collections()?.every(({ isFavorites }) => isFavorites) ??
			false,
	);

	// An edited title makes a new object, which must not load the books again.
	private readonly openBookIds = computed(
		() => this.openCollection()?.bookIds ?? null,
	);
	private readonly openBooks = signal<OpenBooks>({
		ids: null,
		books: [],
		failed: false,
	});
	protected readonly isLoadingBooks = computed(
		() => this.openBooks().ids !== this.openBookIds(),
	);
	protected readonly books = computed(() =>
		this.isLoadingBooks() ? [] : this.openBooks().books,
	);
	protected readonly hasBooksError = computed(
		() => !this.isLoadingBooks() && this.openBooks().failed,
	);

	constructor() {
		this.route.queryParamMap
			.pipe(takeUntilDestroyed())
			.subscribe((params) => this.show(params.get(COLLECTION_PARAM)));

		this.retries
			.pipe(
				startWith(undefined),
				switchMap(() => {
					this.hasError.set(false);
					return this.collectionService
						.getLibrary()
						.pipe(catchError(() => of(null)));
				}),
				takeUntilDestroyed(),
			)
			.subscribe((collections) => {
				this.collections.set(collections);
				this.hasError.set(!collections);
			});

		combineLatest([
			toObservable(this.openBookIds),
			this.bookRetries.pipe(startWith(undefined)),
		])
			.pipe(
				switchMap(([ids]) => {
					if (!ids) return of({ ids, books: [], failed: false });

					return this.collectionService.getCollectionBooks(ids).pipe(
						map((books) => ({ ids, books, failed: false })),
						catchError(() => of({ ids, books: [], failed: true })),
					);
				}),
				takeUntilDestroyed(),
			)
			.subscribe((state) => this.openBooks.set(state));
	}

	protected retry(): void {
		this.retries.next();
	}

	protected retryBooks(): void {
		this.openBooks.set({ ids: null, books: [], failed: false });
		this.bookRetries.next();
	}

	protected goBack(): void {
		const previous =
			this.router.lastSuccessfulNavigation()?.previousNavigation;
		if (previous?.finalUrl?.toString() === '/library') {
			this.location.back();
			return;
		}
		this.closeCollection();
	}

	protected openCardMenu(
		event: MouseEvent,
		collection: LibraryCollection,
	): void {
		if (this.deletingId() === collection.id) {
			event.preventDefault();
			return;
		}
		// The button has 40px around an icon of 20px, which the menu aligns to.
		this.openMenu(event, collection, (button) => ({
			clientX: button.left + 10,
			clientY: button.bottom - 10 + MENU_GAP,
		}));
	}

	protected openHeaderMenu(
		event: MouseEvent,
		collection: LibraryCollection,
	): void {
		this.openMenu(event, collection, (button) => ({
			clientX: button.right - MENU_WIDTH,
			clientY: button.bottom + MENU_GAP,
		}));
	}

	private openMenu(
		event: MouseEvent,
		collection: LibraryCollection,
		besideButton: (
			button: DOMRect,
		) => Pick<MouseEventInit, 'clientX' | 'clientY'>,
	): void {
		// Only the right click has a position of its own: from the keyboard, a
		// click comes at 0, 0.
		const anchored =
			event.type === 'contextmenu'
				? event
				: new MouseEvent(
						event.type,
						besideButton(
							(
								event.currentTarget as HTMLElement
							).getBoundingClientRect(),
						),
					);
		event.stopPropagation();
		this.contextMenuService.open(anchored, this.menuOf(collection));
	}

	private menuOf(collection: LibraryCollection): ContextMenuItem[] {
		return [
			{
				label: 'Editar',
				icon: 'edit',
				action: () => this.edit(collection),
			},
			{
				label: 'Compartilhar',
				icon: 'share',
				action: () => this.share(collection),
			},
			{ type: 'separator' },
			{
				label: 'Excluir',
				icon: 'trash',
				danger: true,
				action: () => this.confirmDelete(collection),
			},
		];
	}

	private edit(collection: LibraryCollection): void {
		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: CollectionEditModalComponent,
			componentData: {
				initialData: {
					title: collection.title,
					description: collection.description ?? '',
					isPublic: collection.isPublic,
				},
				close: (data: CollectionEditData | null) =>
					this.save(collection.id, data),
			},
			closeButton: false,
		});
	}

	/** Resolves to the message to show in the dialog, when it fails. */
	private async save(
		id: string,
		data: CollectionEditData | null,
	): Promise<string | null> {
		if (!data) {
			this.modalService.close();
			return null;
		}

		const dialog = this.notificationService.modal();
		// The dialog can be dismissed, or replaced by another, before the answer.
		const isDialogOpen = () => this.notificationService.modal() === dialog;

		try {
			await firstValueFrom(
				this.collectionService.updateCollection(id, data),
			);
		} catch {
			const message = 'Não foi possível salvar a coleção.';
			if (isDialogOpen()) return `${message} Tente novamente.`;
			this.notificationService.error(message);
			return null;
		}

		this.collections.update(
			(collections) =>
				collections?.map((collection) =>
					collection.id === id
						? { ...collection, ...data }
						: collection,
				) ?? null,
		);
		if (isDialogOpen()) this.modalService.close();
		return null;
	}

	private async share({
		id,
		ownerId,
		isPublic,
	}: LibraryCollection): Promise<void> {
		if (!isPublic) {
			this.notificationService.info(
				'Só dá para compartilhar uma coleção pública. Mude isso em Editar.',
			);
			return;
		}

		// The API only finds the collection of someone else through its owner.
		const path = this.router.createUrlTree(['/collection', id], {
			queryParams: { owner: ownerId },
		});
		try {
			await this.window.navigator.clipboard.writeText(
				`${this.window.location.origin}${path}`,
			);
			this.notificationService.success('Link da coleção copiado.');
		} catch {
			this.notificationService.error('Não foi possível copiar o link.');
		}
	}

	private confirmDelete(collection: LibraryCollection): void {
		this.modalService.show(
			`Excluir “${collection.title}”?`,
			'A coleção some, mas os livros continuam no site. Não dá para desfazer.',
			[
				{
					label: 'Cancelar',
					type: 'secondary',
					callback: () => this.modalService.close(),
				},
				{
					label: 'Excluir',
					type: 'danger',
					callback: () => {
						this.modalService.close();
						this.delete(collection.id);
					},
				},
			],
		);
	}

	private async delete(id: string): Promise<void> {
		this.deletingId.set(id);
		try {
			await firstValueFrom(this.collectionService.deleteCollection(id));
		} catch {
			this.notificationService.error(
				'Não foi possível excluir a coleção.',
			);
			return;
		} finally {
			this.deletingId.set(null);
		}

		this.collections.update(
			(collections) =>
				collections?.filter((collection) => collection.id !== id) ??
				null,
		);
		if (this.openId() === id) this.closeCollection();
	}

	private show(id: string | null): void {
		this.openId.set(id);
		// The path stays the same, so the router does not go to the top. The
		// browser restores the position when going back.
		if (id && this.router.currentNavigation()?.trigger === 'imperative') {
			this.window.scrollTo({ top: 0, behavior: 'instant' });
		}
	}

	/** Takes the place of the collection in the history. */
	private closeCollection(): void {
		this.router.navigate(['/library'], { replaceUrl: true });
	}

	private linkTo(id: string): UrlTree {
		return this.router.createUrlTree(['/library'], {
			queryParams: { [COLLECTION_PARAM]: id },
		});
	}
}
