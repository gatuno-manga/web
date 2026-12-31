import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	output,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { ThemeService } from '@core/services/theme/theme.service';
import { RandomBookService } from '@features/books/services/random-book.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

interface NavItem {
	label: string;
	icon: string;
	route?: string;
	action?: () => void;
}

interface NavGroup {
	items: NavItem[];
}

@Component({
	selector: 'app-side-nav',
	standalone: true,
	imports: [RouterModule, IconsComponent],
	templateUrl: './side-nav.component.html',
	styleUrl: './side-nav.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SideNavComponent {
	close = output<void>();
	private themeService = inject(ThemeService);
	private userTokenService = inject(UserTokenService);
	private randomBookService = inject(RandomBookService);

	isDarkTheme = computed(() => this.themeService.currentTheme() === 'dark');
	isLoggedIn = this.userTokenService.hasValidAccessTokenSignal;
	isAdmin = this.userTokenService.isAdminSignal;

	get navGroups(): NavGroup[] {
		return [
			{
				items: [
					{ label: 'Home', icon: 'grid', route: '/' },
					{ label: 'Livros', icon: 'book', route: '/books' },
					this.isLoggedIn()
						? { label: 'Perfil', icon: 'user', route: '/user' }
						: {
								label: 'Entrar',
								icon: 'user',
								route: '/auth/login',
							},
				],
			},
			{
				items: [
					{
						label: 'Ultimas leituras',
						icon: 'clock',
						route: '/latest-reads',
					},
					...(this.isLoggedIn()
						? [
								{
									label: 'Minha Biblioteca',
									icon: 'bookmark',
									route: '/library',
								},
							]
						: []),
					{
						label: 'Livro aleatório',
						icon: 'shuffle',
						action: () => this.goToRandomBook(),
					},
				],
			},
			...(this.isAdmin()
				? [
						{
							items: [
								{
									label: 'Dashboard',
									icon: 'grid',
									route: '/dashboard',
								},
							],
						},
					]
				: []),
		];
	}

	onClose() {
		this.close.emit();
	}

	goToRandomBook() {
		this.onClose();
		this.randomBookService.open();
	}
}
