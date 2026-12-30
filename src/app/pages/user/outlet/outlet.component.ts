import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	OnDestroy,
	PLATFORM_ID,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
	ActivatedRoute,
	NavigationEnd,
	Router,
	RouterModule,
} from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NetworkStatusService } from '@core/services/realtime/network-status.service';
import { SearchService } from '@features/user/services/search.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { filter, firstValueFrom, map, startWith } from 'rxjs';

@Component({
	selector: 'app-outlet',
	imports: [RouterModule, IconsComponent, NgTemplateOutlet],
	templateUrl: './outlet.component.html',
	styleUrl: './outlet.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OutletComponent implements OnDestroy {
	readonly networkStatus = inject(NetworkStatusService);
	private readonly authService = inject(AuthService);
	private readonly router = inject(Router);
	private readonly route = inject(ActivatedRoute);
	readonly searchService = inject(SearchService);
	readonly userTokenService = inject(UserTokenService);

	/** The server does not know the session: only the browser can ask to sign in. */
	readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	readonly generalLinks = [
		{ path: 'all', label: 'Todas', icon: 'grid' },
		{ path: 'filter', label: 'Filtro', icon: 'filter' },
		{ path: 'appearance', label: 'Aparência', icon: 'image' },
		{ path: 'readings', label: 'Leitura', icon: 'book-open' },
		{ path: 'notifications', label: 'Notificações', icon: 'bell' },
	];
	readonly accountLinks = [
		{ path: 'profile', label: 'Perfil', icon: 'user' },
		{ path: 'security', label: 'Segurança', icon: 'lock' },
	];

	private readonly page$ = this.router.events.pipe(
		filter((event) => event instanceof NavigationEnd),
		startWith(null),
		map(() => this.router.url.split(/[?#]/)[0].split('/').pop() ?? ''),
	);
	readonly page = toSignal(this.page$, { requireSync: true });
	readonly needsAccount = computed(() =>
		this.accountLinks.some((link) => link.path === this.page()),
	);

	constructor() {
		// The results are shown in "Todas": a search left behind in another page
		// would be text with no effect.
		this.page$.pipe(takeUntilDestroyed()).subscribe((page) => {
			if (page !== 'all') this.searchService.setQuery('');
		});
	}

	ngOnDestroy(): void {
		this.searchService.setQuery('');
	}

	async logout(): Promise<void> {
		try {
			await firstValueFrom(this.authService.logout());
			this.router.navigate(['/']);
		} catch (error) {
			console.error('Logout failed', error);
		}
	}

	async updateSearch(event: Event): Promise<void> {
		const query = (event.target as HTMLInputElement).value;
		if (query.trim() && this.page() !== 'all') {
			await this.router.navigate(['all'], { relativeTo: this.route });
		}
		// Read again: more letters may have been typed during the navigation.
		this.searchService.setQuery((event.target as HTMLInputElement).value);
	}

	revealTab(nav: HTMLElement, tab: HTMLElement): void {
		nav.scrollLeft =
			tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
	}
}
