import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { SearchService } from '@features/user/services/search.service';
import { AppearanceComponent } from '../appearance/appearance.component';
import { FilterComponent } from '../filter/filter.component';
import { NotificationsSettingsComponent } from '../notifications/notifications.component';
import { ProfileComponent } from '../profile/profile.component';
import { ReadingsComponent } from '../readings/readings.component';
import { SecurityComponent } from '../security/security.component';
import { SettingsSearchDirective } from './settings-search.directive';

@Component({
	selector: 'app-all-settings',
	standalone: true,
	imports: [
		FilterComponent,
		AppearanceComponent,
		ReadingsComponent,
		ProfileComponent,
		SecurityComponent,
		NotificationsSettingsComponent,
		SettingsSearchDirective,
	],
	templateUrl: './all-settings.component.html',
	styleUrl: './all-settings.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AllSettingsComponent {
	private readonly metaService = inject(MetaDataService);
	private readonly searchService = inject(SearchService);
	public readonly userTokenService = inject(UserTokenService);

	readonly query = computed(() => this.searchService.query().trim());

	constructor() {
		this.metaService.setMetaData({
			title: 'Todas as Configurações',
			description:
				'Veja e gerencie todas as suas configurações em um só lugar.',
		});
	}
}
