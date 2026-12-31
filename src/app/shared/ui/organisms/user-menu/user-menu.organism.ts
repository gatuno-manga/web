import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	HostListener,
	Injector,
	inject,
	OnInit,
	signal,
	viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { UserTokenService } from '@core/services/auth/user-token.service';
import {
	AppTheme,
	THEMES,
	ThemeService,
} from '@core/services/theme/theme.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { UserService } from '@features/user/services/user.service';
import { SensitiveContentResponse } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { AsideComponent } from '@ui/organisms/aside/aside.component';

export type MenuView = 'main' | 'theme' | 'filter';

@Component({
	selector: 'app-user-menu',
	standalone: true,
	imports: [NgTemplateOutlet, RouterLink, IconsComponent, AsideComponent],
	templateUrl: './user-menu.organism.html',
	styleUrl: './user-menu.organism.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(keydown.escape)': 'closeWithKeyboard()' },
})
export class UserMenuOrganismComponent implements OnInit {
	private breakpointObserver = inject(BreakpointObserver);
	private userService = inject(UserService);
	private userTokenService = inject(UserTokenService);
	private themeService = inject(ThemeService);
	private authService = inject(AuthService);
	private sensitiveContentService = inject(SensitiveContentService);
	private elementRef = inject(ElementRef);
	private destroyRef = inject(DestroyRef);

	isLargeScreen = signal(false);
	isOpen = signal(false);
	currentView = signal<MenuView>('main');

	readonly menuId = 'user-menu';
	private trigger =
		viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
	private menu = viewChild<ElementRef<HTMLElement>>('menu');
	private injector = inject(Injector);

	isLoggedIn = this.userTokenService.hasValidAccessTokenSignal;
	userProfile = this.userService.profileSignal;
	protected profileLink = computed(() => {
		const id = this.userProfile()?.id;
		return id ? ['/users', id] : null;
	});
	protected readonly themes = THEMES;
	currentTheme = this.themeService.currentTheme;

	availableFilters = signal<SensitiveContentResponse[]>([]);
	activeFilters = this.sensitiveContentService.allowContentSignal;

	constructor() {
		this.breakpointObserver
			.observe(['(min-width: 768px)'])
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe((result) => {
				this.isLargeScreen.set(result.matches);
			});
	}

	ngOnInit() {
		this.sensitiveContentService
			.getSensitiveContent()
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe((filters) => {
				this.availableFilters.set(filters);
			});
	}

	toggle() {
		if (!this.isOpen()) this.currentView.set('main');
		this.isOpen.update((v) => !v);
	}

	close() {
		this.isOpen.set(false);
	}

	closeWithKeyboard() {
		if (!this.isOpen()) return;
		this.close();
		this.trigger().nativeElement.focus();
	}

	setView(view: MenuView) {
		this.currentView.set(view);
		this.focusItem('button');
	}

	backToMain() {
		const view = this.currentView();
		this.currentView.set('main');
		this.focusItem(`[data-view=${view}]`);
	}

	/** Trocar de lista remove o botão que tinha o foco. */
	private focusItem(selector: string) {
		afterNextRender(
			() =>
				this.menu()
					?.nativeElement.querySelector<HTMLElement>(selector)
					?.focus(),
			{ injector: this.injector },
		);
	}

	@HostListener('document:click', ['$event'])
	onDocumentClick(event: MouseEvent) {
		if (this.isLargeScreen() && this.isOpen()) {
			const target = event.target as HTMLElement;
			if (!this.elementRef.nativeElement.contains(target)) {
				this.close();
			}
		}
	}

	setTheme(theme: AppTheme) {
		this.themeService.setTheme(theme);
	}

	toggleFilter(filterName: string) {
		const current = this.activeFilters();
		const updated = current.includes(filterName)
			? current.filter((f) => f !== filterName)
			: [...current, filterName];
		this.sensitiveContentService.setContentAllow(updated);
	}

	isFilterActive(filterName: string): boolean {
		return this.activeFilters().includes(filterName);
	}

	logout() {
		this.authService.logout().subscribe();
		this.close();
	}
}
