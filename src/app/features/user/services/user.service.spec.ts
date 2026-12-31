import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { signal, WritableSignal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { Role, UserProfile } from '@models/user.models';
import { UserService } from './user.service';

describe('UserService', () => {
	let service: UserService;
	let httpMock: HttpTestingController;
	let userTokenServiceMock: {
		hasValidAccessTokenSignal: WritableSignal<boolean>;
		hasValidAccessToken: boolean;
	};

	const mockProfile: UserProfile = {
		id: '1',
		email: 'test@example.com',
		userName: 'testuser',
		name: 'Test User',
		roles: [{ id: 'r1', name: Role.USER }],
		permissions: ['profile:manage'],
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
	};

	beforeEach(() => {
		userTokenServiceMock = {
			hasValidAccessTokenSignal: signal(false),
			hasValidAccessToken: false,
		};

		TestBed.configureTestingModule({
			imports: [HttpClientTestingModule],
			providers: [
				UserService,
				{ provide: UserTokenService, useValue: userTokenServiceMock },
			],
		});

		service = TestBed.inject(UserService);
		httpMock = TestBed.inject(HttpTestingController);
	});

	afterEach(() => {
		httpMock.verify();
	});

	it('should be created', () => {
		expect(service).toBeTruthy();
	});

	it('should fetch profile when user becomes authenticated', fakeAsync(() => {
		userTokenServiceMock.hasValidAccessTokenSignal.set(true);
		TestBed.flushEffects();
		tick();

		const req = httpMock.expectOne('/users/me');
		expect(req.request.method).toBe('GET');
		req.flush({ data: mockProfile });

		tick();
		expect(service.profileSignal()).toEqual(mockProfile);
	}));

	it('should clear profile when user logs out', fakeAsync(() => {
		// First set a profile
		(service as any)._profile.set(mockProfile);
		expect(service.profileSignal()).toEqual(mockProfile);

		// Act: Simulate logout
		userTokenServiceMock.hasValidAccessTokenSignal.set(false);
		TestBed.flushEffects();
		tick();

		expect(service.profileSignal()).toBeNull();
	}));

	describe('fetchMe', () => {
		it('should set profile on success', () => {
			service.fetchMe().subscribe((profile) => {
				expect(profile).toEqual(mockProfile);
				expect(service.profileSignal()).toEqual(mockProfile);
			});

			const req = httpMock.expectOne('/users/me');
			req.flush({ data: mockProfile });
		});

		it('should set profile to null on error', () => {
			service.fetchMe().subscribe((profile) => {
				expect(profile).toBeNull();
				expect(service.profileSignal()).toBeNull();
			});

			const req = httpMock.expectOne('/users/me');
			req.flush('Error', { status: 500, statusText: 'Server Error' });
		});
	});

	describe('hasPermission', () => {
		const load = (profile: UserProfile) => {
			service.fetchMe().subscribe();
			httpMock.expectOne('/users/me').flush({ data: profile });
		};

		it('grants everything to the admin role sent by the API', () => {
			load({
				...mockProfile,
				roles: [{ id: 'r2', name: Role.ADMIN }],
				permissions: [],
			});

			expect(service.hasPermission(Role.ADMIN)).toBeTrue();
			expect(service.hasPermission('internal:books:edit')).toBeTrue();
		});

		it('grants other roles only their own permissions', () => {
			load(mockProfile);

			expect(service.hasPermission('profile:manage')).toBeTrue();
			expect(service.hasPermission(Role.ADMIN)).toBeFalse();
			expect(service.hasPermission('internal:books:edit')).toBeFalse();
		});

		it('keeps the permissions and images after an update that omits them', () => {
			load({ ...mockProfile, profileImageUrl: 'avatar-url' });
			const { permissions: _, ...entity } = mockProfile;

			service.updateProfile({ name: 'New' }).subscribe();
			httpMock
				.expectOne('/users')
				.flush({ data: { ...entity, name: 'New' } });

			expect(service.profileSignal()?.name).toBe('New');
			expect(service.profileSignal()?.profileImageUrl).toBe('avatar-url');
			expect(service.hasPermission('profile:manage')).toBeTrue();
		});

		it('keeps the permissions after an upload that empties them', () => {
			load(mockProfile);
			const file = new File([''], 'image.png', { type: 'image/png' });
			const data = { ...mockProfile, permissions: [] };

			service.uploadAvatar(file).subscribe();
			httpMock.expectOne('/users/me/avatar').flush({ data });
			expect(service.hasPermission('profile:manage')).toBeTrue();

			service.uploadBanner(file).subscribe();
			httpMock.expectOne('/users/me/banner').flush({ data });
			expect(service.hasPermission('profile:manage')).toBeTrue();
		});
	});

	describe('updateProfile', () => {
		it('should update profile and local state', () => {
			const updateData = { name: 'New Name' };
			const updatedProfile = { ...mockProfile, ...updateData };
			service.fetchMe().subscribe();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });

			service.updateProfile(updateData).subscribe((profile) => {
				expect(profile).toEqual(updatedProfile);
				expect(service.profileSignal()).toEqual(updatedProfile);
			});

			const req = httpMock.expectOne('/users');
			expect(req.request.method).toBe('PATCH');
			expect(req.request.body).toEqual(updateData);
			req.flush({ data: updatedProfile });
		});
	});

	describe('uploadAvatar', () => {
		it('should upload avatar and update local state', () => {
			const file = new File([''], 'avatar.png', { type: 'image/png' });
			const updatedProfile = {
				...mockProfile,
				profileImageUrl: 'new-avatar-url',
			};
			service.fetchMe().subscribe();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });

			service.uploadAvatar(file).subscribe((profile) => {
				expect(profile).toEqual(updatedProfile);
				expect(service.profileSignal()).toEqual(updatedProfile);
			});

			const req = httpMock.expectOne('/users/me/avatar');
			expect(req.request.method).toBe('PATCH');
			expect(req.request.body instanceof FormData).toBeTrue();
			req.flush({ data: updatedProfile });
		});
	});

	describe('an update answered without a loaded profile', () => {
		const { permissions: _, ...entity } = mockProfile;

		it('loads the full profile instead of storing the reply', () => {
			userTokenServiceMock.hasValidAccessTokenSignal.set(true);
			TestBed.tick();
			httpMock
				.expectOne('/users/me')
				.flush(null, { status: 500, statusText: 'Server Error' });

			service.updateProfile({ name: 'New' }).subscribe();
			httpMock
				.expectOne('/users')
				.flush({ data: { ...entity, name: 'New' } });
			expect(service.profileSignal()).toBeNull();
			httpMock
				.expectOne('/users/me')
				.flush({ data: { ...mockProfile, name: 'New' } });

			expect(service.profileSignal()?.name).toBe('New');
			expect(service.hasPermission('profile:manage')).toBeTrue();
		});

		it('stores nothing after signing out', () => {
			userTokenServiceMock.hasValidAccessTokenSignal.set(true);
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			service.updateProfile({ name: 'New' }).subscribe();

			userTokenServiceMock.hasValidAccessTokenSignal.set(false);
			TestBed.tick();
			httpMock.expectOne('/users').flush({ data: entity });
			httpMock.expectNone('/users/me');

			userTokenServiceMock.hasValidAccessTokenSignal.set(true);
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			expect(service.hasPermission('profile:manage')).toBeTrue();
		});
	});
});
