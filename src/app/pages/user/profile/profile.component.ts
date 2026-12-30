import {
	ChangeDetectionStrategy,
	Component,
	effect,
	inject,
	input,
	signal,
	WritableSignal,
} from '@angular/core';
import {
	FormBuilder,
	FormGroup,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '@core/services/auth/auth.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ProfileVisibilityComponent } from '@features/user/components/profile-visibility/profile-visibility.component';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { UserService } from '@features/user/services/user.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { FileInputComponent } from '@ui/molecules/file-input/file-input.component';
import { firstValueFrom, Observable } from 'rxjs';

@Component({
	selector: 'app-profile',
	imports: [
		ReactiveFormsModule,
		IconsComponent,
		TextInputComponent,
		FileInputComponent,
		ProfileVisibilityComponent,
		SettingsPageComponent,
		SettingsSectionComponent,
	],
	templateUrl: './profile.component.html',
	styleUrl: './profile.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileComponent {
	private readonly userService = inject(UserService);
	private readonly notificationService = inject(NotificationService);
	private readonly fb = inject(FormBuilder);

	isListView = input<boolean>(false);

	profileSignal = this.userService.profileSignal;
	profileForm: FormGroup;
	isLoading = signal(false);
	saveFailed = signal(false);
	imageError = signal<string | null>(null);
	isAvatarLoading = signal(false);
	isBannerLoading = signal(false);

	constructor(
		private readonly authService: AuthService,
		private readonly router: Router,
	) {
		this.profileForm = this.fb.group({
			userName: [
				'',
				[
					Validators.required,
					Validators.minLength(3),
					Validators.maxLength(50),
				],
			],
			name: ['', [Validators.maxLength(100)]],
		});

		effect(() => {
			const profile = this.userService.profileSignal();
			// A new image also changes the profile: it must not undo what is being typed.
			if (profile && this.profileForm.pristine) {
				this.profileForm.patchValue({
					userName: profile.userName,
					name: profile.name || '',
				});
			}
		});
	}

	async saveProfile(): Promise<void> {
		if (this.profileForm.invalid || this.isLoading()) return;

		this.isLoading.set(true);
		this.saveFailed.set(false);
		try {
			await firstValueFrom(
				this.userService.updateProfile(this.profileForm.value),
			);
			this.profileForm.markAsPristine();
			this.notificationService.success('Perfil salvo.');
		} catch (error) {
			console.error('Error saving profile', error);
			this.saveFailed.set(true);
		} finally {
			this.isLoading.set(false);
		}
	}

	async onAvatarSelected(
		file: File | null,
		input: FileInputComponent,
	): Promise<void> {
		if (!file) return;
		await this.uploadImage(
			this.userService.uploadAvatar(file),
			this.isAvatarLoading,
			input,
		);
	}

	async onBannerSelected(
		file: File | null,
		input: FileInputComponent,
	): Promise<void> {
		if (!file) return;
		await this.uploadImage(
			this.userService.uploadBanner(file),
			this.isBannerLoading,
			input,
		);
	}

	private async uploadImage(
		upload: Observable<unknown>,
		isUploading: WritableSignal<boolean>,
		input: FileInputComponent,
	): Promise<void> {
		this.imageError.set(null);
		isUploading.set(true);
		try {
			await firstValueFrom(upload);
		} catch (error) {
			console.error('Error uploading image', error);
			// The preview is of an image that was not saved.
			input.localPreviewUrl.set(null);
			this.imageError.set(
				'Não foi possível enviar a imagem. Tente de novo.',
			);
		} finally {
			isUploading.set(false);
		}
	}

	async logout(): Promise<void> {
		try {
			await firstValueFrom(this.authService.logout());
			this.router.navigate(['/']);
		} catch (error) {
			console.error('Error logging out', error);
		}
	}
}
