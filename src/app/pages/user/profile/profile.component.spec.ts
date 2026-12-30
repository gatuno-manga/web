import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { ProfileVisibilityService } from '@features/user/services/profile-visibility.service';
import { UserService } from '@features/user/services/user.service';
import { UserProfile } from '@models/user.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { FileInputComponent } from '@ui/molecules/file-input/file-input.component';
import { of, throwError } from 'rxjs';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
	let component: ProfileComponent;
	let fixture: ComponentFixture<ProfileComponent>;
	let userServiceSpy: jasmine.SpyObj<UserService>;

	const mockProfile: UserProfile = {
		id: '1',
		email: 'test@example.com',
		userName: 'testuser',
		name: 'Test User',
		roles: [],
		createdAt: '',
		updatedAt: '',
	};

	const profile = signal<UserProfile | null>(null);

	beforeEach(async () => {
		profile.set(mockProfile);
		userServiceSpy = jasmine.createSpyObj(
			'UserService',
			['updateProfile', 'uploadAvatar', 'uploadBanner'],
			{
				profileSignal: profile,
			},
		);

		await TestBed.configureTestingModule({
			imports: [
				ProfileComponent,
				SharedTestingModule,
				ReactiveFormsModule,
			],
			providers: [
				provideZonelessChangeDetection(),
				{ provide: UserService, useValue: userServiceSpy },
				{
					provide: ProfileVisibilityService,
					useValue: { getItems: () => of([]) },
				},
			],
		}).compileComponents();

		fixture = TestBed.createComponent(ProfileComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should initialize the form with profile data', () => {
		expect(component.profileForm.get('userName')?.value).toBe(
			mockProfile.userName,
		);
		expect(component.profileForm.get('name')?.value).toBe(mockProfile.name);
	});

	it('should call updateProfile on saveProfile', () => {
		userServiceSpy.updateProfile.and.returnValue(of(mockProfile));
		component.profileForm.markAsDirty();
		component.saveProfile();
		expect(userServiceSpy.updateProfile).toHaveBeenCalledWith(
			component.profileForm.value,
		);
	});

	it('keeps what is being typed when the profile changes', async () => {
		component.profileForm.controls['name'].setValue('Novo nome');
		component.profileForm.markAsDirty();
		profile.set({ ...mockProfile, profileImageUrl: '/new.webp' });
		await fixture.whenStable();

		expect(component.profileForm.value.name).toBe('Novo nome');
	});

	it('explains a refused save and keeps the changes to try again', async () => {
		spyOn(console, 'error');
		userServiceSpy.updateProfile.and.returnValue(
			throwError(() => new Error('409')),
		);
		component.profileForm.controls['userName'].setValue('outro');
		component.profileForm.markAsDirty();
		await component.saveProfile();
		await fixture.whenStable();

		expect(
			fixture.nativeElement.querySelector('[role=alert]').textContent,
		).toContain('Não foi possível salvar');
		expect(
			fixture.nativeElement.querySelector('[type=submit]').disabled,
		).toBeFalse();
	});

	it('does not leave the preview of an image that was not saved', async () => {
		spyOn(console, 'error');
		userServiceSpy.uploadAvatar.and.returnValue(
			throwError(() => new Error('500')),
		);
		const input = { localPreviewUrl: signal<string | null>('blob:x') };
		await component.onAvatarSelected(
			new File([], 'a.png'),
			input as unknown as FileInputComponent,
		);
		await fixture.whenStable();

		expect(input.localPreviewUrl()).toBeNull();
		expect(component.isAvatarLoading()).toBeFalse();
		expect(
			fixture.nativeElement.querySelector('[role=alert]').textContent,
		).toContain('Não foi possível enviar a imagem');
	});
});
