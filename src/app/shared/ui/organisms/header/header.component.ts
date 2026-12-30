import { Location } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	inject,
	input,
	output,
	viewChild,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SearchMoleculeComponent } from '@ui/molecules/search/search.molecule';
import { NotificationMenuOrganismComponent } from '@ui/organisms/notification-menu/notification-menu.organism';
import { UserMenuOrganismComponent } from '@ui/organisms/user-menu/user-menu.organism';

@Component({
	selector: 'app-header',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		RouterModule,
		IconsComponent,
		IconButtonComponent,
		SearchMoleculeComponent,
		NotificationMenuOrganismComponent,
		UserMenuOrganismComponent,
	],
	templateUrl: './header.component.html',
	styleUrl: './header.component.scss',
})
export class HeaderComponent {
	private location = inject(Location);
	private userTokenService = inject(UserTokenService);

	toggleMenu = output<void>();
	hideLogo = input<boolean>(false);

	/** Cobre o conteúdo que passa por trás do header ao rolar */
	solid = input<boolean>(false);

	/** Id do menu lateral aberto pelo botão de menu */
	menuId = input<string | null>(null);

	private menuButton = viewChild<IconButtonComponent>('menuButton');

	backPage() {
		this.location.back();
	}

	focusMenuButton() {
		this.menuButton()?.focus();
	}

	isLoggedIn = this.userTokenService.hasValidAccessTokenSignal;
	isAdmin = this.userTokenService.isAdminSignal;
}
