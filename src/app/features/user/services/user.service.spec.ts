import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { permissionGuard } from '@features/authentication/guards/permission.guard';
import { Role, UserProfile } from '@models/user.models';
import { Observable } from 'rxjs';
import { UserService } from './user.service';

describe('UserService', () => {
	let service: UserService;
	let httpMock: HttpTestingController;
	let userTokenServiceMock: {
		hasValidAccessTokenSignal: WritableSignal<boolean>;
		userIdSignal: WritableSignal<string | null>;
	};

	const signIn = (userId: string) => {
		userTokenServiceMock.userIdSignal.set(userId);
		userTokenServiceMock.hasValidAccessTokenSignal.set(true);
	};
	const signOut = () => {
		userTokenServiceMock.hasValidAccessTokenSignal.set(false);
		userTokenServiceMock.userIdSignal.set(null);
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
			userIdSignal: signal<string | null>(null),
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

	it('should fetch profile when user becomes authenticated', () => {
		signIn('1');
		TestBed.tick();

		const req = httpMock.expectOne('/users/me');
		expect(req.request.method).toBe('GET');
		req.flush({ data: mockProfile });

		expect(service.profileSignal()).toEqual(mockProfile);
	});

	it('should clear profile when user logs out', () => {
		signIn('1');
		TestBed.tick();
		httpMock.expectOne('/users/me').flush({ data: mockProfile });

		signOut();

		expect(service.profileSignal()).toBeNull();
	});

	it('sends one request at startup, shared with the permission guard', () => {
		signIn('1');
		const allowed: unknown[] = [];
		const guard = permissionGuard('profile:manage');
		const navigate = () =>
			TestBed.runInInjectionContext(() =>
				guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
			);

		(navigate() as Observable<unknown>).subscribe((r) => allowed.push(r));
		TestBed.tick();
		(navigate() as Observable<unknown>).subscribe((r) => allowed.push(r));
		httpMock.expectOne('/users/me').flush({ data: mockProfile });

		expect(allowed).toEqual([true, true]);
		expect(navigate()).toBe(true);
	});

	it('does not repeat a request that ended before the startup effect', () => {
		signIn('1');
		service.fetchMe().subscribe();
		httpMock.expectOne('/users/me').flush({ data: mockProfile });

		TestBed.tick();

		httpMock.expectNone('/users/me');
	});

	it('asks again after a request that failed', () => {
		signIn('1');
		service.fetchMe().subscribe();
		httpMock
			.expectOne('/users/me')
			.flush(null, { status: 500, statusText: 'Server Error' });

		service.fetchMe().subscribe();
		httpMock.expectOne('/users/me').flush({ data: mockProfile });

		expect(service.profileSignal()).toEqual(mockProfile);
	});

	describe('when the account changes', () => {
		const other: UserProfile = {
			...mockProfile,
			id: '2',
			userName: 'other',
			permissions: [],
		};

		it('hides the previous profile and loads the new one', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });

			signIn('2');
			expect(service.profileSignal()).toBeNull();
			expect(service.hasPermission('profile:manage')).toBe(false);

			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: other });
			expect(service.profileSignal()).toEqual(other);
		});

		it('ignores the late answer of the previous account', () => {
			signIn('1');
			TestBed.tick();
			const late = httpMock.expectOne('/users/me');

			signIn('2');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: other });
			late.flush({ data: mockProfile });

			expect(service.profileSignal()).toEqual(other);
		});

		it('ignores the late failure of the previous account', () => {
			signIn('1');
			TestBed.tick();
			const late = httpMock.expectOne('/users/me');

			signOut();
			TestBed.tick();
			signIn('2');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: other });
			late.flush(null, { status: 401, statusText: 'Unauthorized' });

			expect(service.profileSignal()).toEqual(other);
		});

		it('ignores the late answer of an account left for the previous one', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			signIn('2');
			TestBed.tick();
			const late = httpMock.expectOne('/users/me');

			signIn('1');
			TestBed.tick();
			late.flush({ data: other });

			expect(service.profileSignal()).toEqual(mockProfile);
		});

		it('ignores the update answered after the account changed', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			service.updateProfile({ name: 'New' }).subscribe();

			signIn('2');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: other });
			httpMock
				.expectOne('/users')
				.flush({ data: { ...mockProfile, name: 'New' } });

			expect(service.profileSignal()).toEqual(other);
		});

		it('keeps an update answered while another account was signed in', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			service.updateProfile({ name: 'New' }).subscribe();

			signIn('2');
			TestBed.tick();
			const pending = httpMock.expectOne('/users/me');
			httpMock
				.expectOne('/users')
				.flush({ data: { ...mockProfile, name: 'New' } });
			signIn('1');
			TestBed.tick();
			pending.flush({ data: other });

			expect(service.profileSignal()?.name).toBe('New');
		});

		it('does not reuse a request sent before signing out', () => {
			signIn('1');
			TestBed.tick();
			const old = httpMock.expectOne('/users/me');

			signOut();
			TestBed.tick();
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			old.flush(null, { status: 401, statusText: 'Unauthorized' });

			expect(service.profileSignal()).toEqual(mockProfile);
		});
	});

	describe('fetchMe', () => {
		beforeEach(() => signIn('1'));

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
		beforeEach(() => signIn('1'));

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

			expect(service.hasPermission(Role.ADMIN)).toBe(true);
			expect(service.hasPermission('internal:books:edit')).toBe(true);
		});

		it('grants other roles only their own permissions', () => {
			load(mockProfile);

			expect(service.hasPermission('profile:manage')).toBe(true);
			expect(service.hasPermission(Role.ADMIN)).toBe(false);
			expect(service.hasPermission('internal:books:edit')).toBe(false);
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
			expect(service.hasPermission('profile:manage')).toBe(true);
		});

		it('keeps the permissions after an upload that empties them', () => {
			load(mockProfile);
			const file = new File([''], 'image.png', { type: 'image/png' });
			const data = { ...mockProfile, permissions: [] };

			service.uploadAvatar(file).subscribe();
			httpMock.expectOne('/users/me/avatar').flush({ data });
			expect(service.hasPermission('profile:manage')).toBe(true);

			service.uploadBanner(file).subscribe();
			httpMock.expectOne('/users/me/banner').flush({ data });
			expect(service.hasPermission('profile:manage')).toBe(true);
		});
	});

	describe('updateProfile', () => {
		beforeEach(() => signIn('1'));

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
		beforeEach(() => signIn('1'));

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
			expect(req.request.body instanceof FormData).toBe(true);
			req.flush({ data: updatedProfile });
		});
	});

	describe('an update answered without a loaded profile', () => {
		const { permissions: _, ...entity } = mockProfile;

		it('loads the full profile instead of storing the reply', () => {
			signIn('1');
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
			expect(service.hasPermission('profile:manage')).toBe(true);
		});

		it('does not reuse a profile request older than the update', () => {
			signIn('1');
			TestBed.tick();
			const older = httpMock.expectOne('/users/me');

			service.updateProfile({ name: 'New' }).subscribe();
			httpMock.expectOne('/users').flush({ data: entity });
			httpMock
				.expectOne('/users/me')
				.flush({ data: { ...mockProfile, name: 'New' } });
			older.flush({ data: mockProfile });

			expect(service.profileSignal()?.name).toBe('New');
		});

		it('keeps the guard waiting for the request that replaces the older one', () => {
			signIn('1');
			const results: unknown[] = [];
			const guard = permissionGuard('profile:manage');
			(
				TestBed.runInInjectionContext(() =>
					guard(
						{} as ActivatedRouteSnapshot,
						{} as RouterStateSnapshot,
					),
				) as Observable<unknown>
			).subscribe((result) => results.push(result));
			const older = httpMock.expectOne('/users/me');

			service.updateProfile({ name: 'New' }).subscribe();
			httpMock.expectOne('/users').flush({ data: entity });
			const newer = httpMock.expectOne('/users/me');
			older.flush({ data: mockProfile });
			expect(results).toEqual([]);
			newer.flush({ data: mockProfile });

			expect(results).toEqual([true]);
		});

		it('loads the new account again when it is updated while loading', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			signIn('2');
			TestBed.tick();
			const older = httpMock.expectOne('/users/me');

			service.updateProfile({ name: 'New' }).subscribe();
			httpMock
				.expectOne('/users')
				.flush({ data: { ...entity, id: '2', name: 'New' } });
			httpMock
				.expectOne('/users/me')
				.flush({ data: { ...mockProfile, id: '2', name: 'New' } });
			older.flush({ data: { ...mockProfile, id: '2' } });

			expect(service.profileSignal()?.name).toBe('New');
		});

		it('stores nothing after signing out', () => {
			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			service.updateProfile({ name: 'New' }).subscribe();

			signOut();
			TestBed.tick();
			httpMock.expectOne('/users').flush({ data: entity });
			httpMock.expectNone('/users/me');

			signIn('1');
			TestBed.tick();
			httpMock.expectOne('/users/me').flush({ data: mockProfile });
			expect(service.hasPermission('profile:manage')).toBe(true);
		});
	});
});
