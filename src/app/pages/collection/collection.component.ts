import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { CollectionViewComponent } from '@features/books/components/collection-view/collection-view.component';
import { CollectionService } from '@features/books/services/collection.service';
import { BookList } from '@models/book.models';
import { CollectionSummary, PublicCollection } from '@models/collection.models';
import { isUuid } from '@shared/utils/uuid.utils';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import {
	catchError,
	combineLatest,
	map,
	Observable,
	of,
	Subject,
	startWith,
	switchMap,
} from 'rxjs';

interface LoadedCollection {
	summary: CollectionSummary;
	books: BookList[];
	ownerId: string;
	ownerName?: string;
}

type CollectionState = 'loading' | 'not-found' | 'failed' | LoadedCollection;

/** The API answers 400 when the address does not even hold a valid id. */
const NOT_FOUND_STATUSES = [400, 404];
const MAX_COVERS = 4;

@Component({
	selector: 'app-collection',
	imports: [ButtonComponent, CollectionViewComponent],
	templateUrl: './collection.component.html',
	styleUrl: './collection.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionComponent {
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly location = inject(Location);
	private readonly metaDataService = inject(MetaDataService);
	private readonly collectionService = inject(CollectionService);
	private readonly retries = new Subject<void>();

	protected readonly state = signal<CollectionState>('loading');
	protected readonly loaded = computed(() => {
		const state = this.state();
		return typeof state === 'object' ? state : null;
	});

	constructor() {
		combineLatest([
			this.route.paramMap,
			this.route.queryParamMap,
			this.retries.pipe(startWith(undefined)),
		])
			.pipe(
				switchMap(([params, queryParams]) =>
					this.load(params.get('id'), queryParams.get('owner')),
				),
				takeUntilDestroyed(),
			)
			.subscribe((state) => {
				this.state.set(state);
				this.setMetaData(state);
			});
	}

	protected retry(): void {
		this.retries.next();
	}

	protected goBack(): void {
		if (this.router.lastSuccessfulNavigation()?.previousNavigation) {
			this.location.back();
			return;
		}
		// Opened from a shared link: there is no page of the site to go back to.
		const ownerId = this.loaded()?.ownerId;
		this.router.navigate(ownerId ? ['/users', ownerId] : ['/home']);
	}

	private load(
		id: string | null,
		ownerId: string | null,
	): Observable<CollectionState> {
		if (!isUuid(id) || !isUuid(ownerId)) return of('not-found');

		return this.collectionService.getPublicCollection(ownerId, id).pipe(
			switchMap((collection) =>
				collection
					? this.withBooks(collection, ownerId)
					: of<CollectionState>('not-found'),
			),
			catchError((error: unknown) =>
				of<CollectionState>(
					error instanceof HttpErrorResponse &&
						NOT_FOUND_STATUSES.includes(error.status)
						? 'not-found'
						: 'failed',
				),
			),
			startWith<CollectionState>('loading'),
		);
	}

	private withBooks(
		collection: PublicCollection,
		ownerId: string,
	): Observable<CollectionState> {
		return this.collectionService
			.getCollectionBooks(collection.bookIds)
			.pipe(
				map((books) => ({
					summary: {
						id: collection.id,
						title: collection.title,
						description: collection.description,
						bookIds: collection.bookIds,
						covers: collection.coverUrl
							? [collection.coverUrl]
							: books
									.flatMap(({ cover }) => cover || [])
									.slice(0, MAX_COVERS),
						blurHash: books[0]?.blurHash,
						dominantColor: books[0]?.dominantColor,
					},
					books,
					ownerId,
					ownerName: collection.ownerName,
				})),
			);
	}

	private setMetaData(state: CollectionState): void {
		if (state === 'not-found') {
			this.metaDataService.setMetaData({
				title: 'Coleção não encontrada',
				robots: 'noindex',
			});
		} else if (typeof state === 'object') {
			const { title, description, covers } = state.summary;
			this.metaDataService.setMetaData({
				title,
				description:
					description ||
					(state.ownerName
						? `Coleção de ${state.ownerName}`
						: undefined),
				image: covers[0],
			});
		}
	}
}
