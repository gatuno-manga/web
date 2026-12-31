import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	inject,
	OnInit,
	signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, UrlTree } from '@angular/router';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { CollectionCardComponent } from '@features/books/components/collection-card/collection-card.component';
import { SavedPageCardComponent } from '@features/user/components/saved-page-card/saved-page-card.component';
import {
	PublicCollection,
	PublicUserBundle,
	PublicUserService,
} from '@features/user/services/public-user.service';
import { isUuid } from '@shared/utils/uuid.utils';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import {
	catchError,
	map,
	Observable,
	of,
	Subject,
	startWith,
	switchMap,
} from 'rxjs';

type PublicUserState =
	| 'loading'
	| 'not-found'
	| 'failed'
	| {
			bundle: PublicUserBundle;
			collections: (PublicCollection & { link: UrlTree })[];
	  };

/** The API answers 400 when the address does not even hold a valid id. */
const NOT_FOUND_STATUSES = [400, 404];

@Component({
	selector: 'app-public-user',
	imports: [
		DatePipe,
		ButtonComponent,
		CollectionCardComponent,
		ImageFallbackDirective,
		SavedPageCardComponent,
	],
	templateUrl: './public-user.component.html',
	styleUrl: './public-user.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicUserComponent implements OnInit {
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly publicUserService = inject(PublicUserService);
	private readonly metaService = inject(MetaDataService);
	private readonly destroyRef = inject(DestroyRef);
	private readonly retries = new Subject<void>();

	protected readonly state = signal<PublicUserState>('loading');
	protected readonly placeholders = Array.from({ length: 6 }, (_, i) => i);

	ngOnInit(): void {
		this.route.paramMap
			.pipe(
				map((params) => params.get('userId') ?? ''),
				switchMap((userId) =>
					this.retries.pipe(
						startWith(undefined),
						switchMap(() => this.load(userId)),
					),
				),
				takeUntilDestroyed(this.destroyRef),
			)
			.subscribe((state) => {
				this.state.set(state);
				this.setMetaData(state);
			});
	}

	protected retry(): void {
		this.retries.next();
	}

	private load(userId: string): Observable<PublicUserState> {
		if (!isUuid(userId)) return of('not-found');

		return this.publicUserService.getPublicUserBundle(userId).pipe(
			map(
				(bundle): PublicUserState => ({
					bundle,
					collections: bundle.collections.map((collection) => ({
						...collection,
						link: this.collectionLink(collection.id, userId),
					})),
				}),
			),
			catchError((error: unknown) =>
				of<PublicUserState>(
					error instanceof HttpErrorResponse &&
						NOT_FOUND_STATUSES.includes(error.status)
						? 'not-found'
						: 'failed',
				),
			),
			startWith<PublicUserState>('loading'),
		);
	}

	/** The API only finds the collection of someone else through its owner. */
	private collectionLink(id: string, owner: string): UrlTree {
		return this.router.createUrlTree(['/collection', id], {
			queryParams: { owner },
		});
	}

	private setMetaData(state: PublicUserState): void {
		if (state === 'not-found') {
			this.metaService.setMetaData({
				title: 'Perfil não encontrado',
				robots: 'noindex',
			});
		} else if (typeof state === 'object') {
			const { userName, profileImageUrl } = state.bundle.profile;
			this.metaService.setMetaData({
				title: `Perfil de ${userName}`,
				description: `Coleções e páginas salvas de ${userName}`,
				image: profileImageUrl,
			});
		}
	}
}
