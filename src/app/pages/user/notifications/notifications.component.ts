import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	signal,
} from '@angular/core';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsRowComponent } from '@features/user/components/settings-row/settings-row.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { NotificationSettingsService } from '@features/user/services/notification-settings.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';

@Component({
	selector: 'app-user-notifications',
	standalone: true,
	imports: [
		IconsComponent,
		SettingsPageComponent,
		SettingsRowComponent,
		SettingsSectionComponent,
		SwitchComponent,
	],
	templateUrl: './notifications.component.html',
	styleUrl: './notifications.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsSettingsComponent {
	public notificationSettings = inject(NotificationSettingsService);
	readonly signedIn = inject(UserTokenService).hasValidAccessTokenSignal;

	isListView = input<boolean>(false);

	/** What the user asked for while the browser and the API have not answered yet. */
	readonly pendingPush = signal<boolean | null>(null);
	private readonly pushFailed = signal(false);

	private readonly isPushBlocked = computed(
		() =>
			!this.notificationSettings.isPushSupported() ||
			this.notificationSettings.isPushDenied(),
	);
	readonly isPushUnavailable = computed(
		() => this.isPushBlocked() || !this.signedIn(),
	);
	readonly pushProblem = computed(() => {
		if (this.isPushBlocked()) {
			return 'O navegador bloqueou ou não aceita notificações.';
		}
		return this.pushFailed()
			? 'Não foi possível mudar os avisos do navegador. Tente de novo.'
			: null;
	});

	async onPushChange(enable: boolean): Promise<void> {
		this.pushFailed.set(false);
		this.pendingPush.set(enable);
		try {
			await this.notificationSettings.togglePushSubscription(enable);
		} catch {
			this.pushFailed.set(true);
		} finally {
			this.pendingPush.set(null);
		}
	}
}
