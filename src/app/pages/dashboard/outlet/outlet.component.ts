import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UserService } from '@features/user/services/user.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

/** Same menu as the settings: a list on the side that becomes tabs. */
@Component({
	selector: 'app-dashboard-outlet',
	imports: [IconsComponent, RouterLink, RouterLinkActive, RouterOutlet],
	templateUrl: './outlet.component.html',
	styleUrls: [
		'../../user/outlet/outlet.component.scss',
		'./outlet.component.scss',
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardOutletComponent {
	private readonly userService = inject(UserService);

	readonly links = computed(() => [
		{ path: 'home', label: 'Visão geral', icon: 'grid' },
		{ path: 'monitoring', label: 'Filas', icon: 'layers' },
		{ path: 'tags', label: 'Tags', icon: 'hash' },
		{
			path: 'sensitive-content',
			label: 'Conteúdo sensível',
			icon: 'alert-triangle',
		},
		...(this.userService.hasPermission('internal:websites:manage')
			? [{ path: 'websites', label: 'Sites', icon: 'globe' }]
			: []),
	]);

	revealTab(nav: HTMLElement, tab: HTMLElement): void {
		nav.scrollLeft =
			tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
	}
}
