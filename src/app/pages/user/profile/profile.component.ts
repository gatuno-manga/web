import {
	ChangeDetectionStrategy,
	Component,
	effect,
	inject,
	input,
	signal,
} from '@angular/core';
import {
	FormBuilder,
	FormGroup,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { ProgressListener } from '@core/http/with-upload-progress';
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

/** What the page knows about each of its two images. */
class ImageUpload {
	readonly isLoading = signal(false);
	readonly progress = signal(0);
	/** Kept after a failure, so that it does not have to be chosen again. */
	readonly unsent = signal<File | null>(null);
}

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
	readonly avatar = new ImageUpload();
	readonly banner = new ImageUpload();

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

	onAvatarSelected(file: File | null): Promise<void> {
		return this.uploadImage(this.avatar, file, (onProgress) =>
			this.userService.uploadAvatar(file as File, onProgress),
		);
	}

	onBannerSelected(file: File | null): Promise<void> {
		return this.uploadImage(this.banner, file, (onProgress) =>
			this.userService.uploadBanner(file as File, onProgress),
		);
	}

	private async uploadImage(
		state: ImageUpload,
		file: File | null,
		send: (onProgress: ProgressListener) => Observable<unknown>,
	): Promise<void> {
		this.imageError.set(null);
		state.unsent.set(null);
		if (!file) return;

		state.progress.set(0);
		state.isLoading.set(true);
		try {
			await firstValueFrom(
				send((progress) => state.progress.set(progress)),
			);
		} catch (error) {
			console.error('Error uploading image', error);
			state.unsent.set(file);
			this.imageError.set(
				'Não foi possível enviar a imagem. Tente de novo.',
			);
		} finally {
			state.isLoading.set(false);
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
