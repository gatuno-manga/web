import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { ProfileVisibilityService } from '@features/user/services/profile-visibility.service';
import { UserService } from '@features/user/services/user.service';
import { UserProfile } from '@models/user.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
	let component: ProfileComponent;
	let fixture: ComponentFixture<ProfileComponent>;
	let userServiceSpy: MockedObject<UserService>;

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
		userServiceSpy = {
			updateProfile: vi.fn().mockName('UserService.updateProfile'),
			uploadAvatar: vi.fn().mockName('UserService.uploadAvatar'),
			uploadBanner: vi.fn().mockName('UserService.uploadBanner'),
			profileSignal: profile,
		} as unknown as typeof userServiceSpy;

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
		userServiceSpy.updateProfile.mockReturnValue(of(mockProfile));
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
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		userServiceSpy.updateProfile.mockReturnValue(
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
		).toBe(false);
	});

	it('offers to send again the image that failed, without choosing it', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		userServiceSpy.uploadAvatar.mockReturnValue(
			throwError(() => new Error('500')),
		);
		const file = new File([], 'a.png');
		await component.onAvatarSelected(file);
		await fixture.whenStable();

		expect(component.avatar.unsent()).toBe(file);
		expect(component.avatar.isLoading()).toBe(false);
		expect(
			fixture.nativeElement.querySelector('[role=alert]').textContent,
		).toContain('Não foi possível enviar a imagem');

		userServiceSpy.uploadAvatar.mockReturnValue(of(mockProfile));
		await component.onAvatarSelected(component.avatar.unsent());

		expect(component.avatar.unsent()).toBeNull();
		expect(component.imageError()).toBeNull();
	});
});
