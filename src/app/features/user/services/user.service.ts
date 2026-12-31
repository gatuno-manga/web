import { HttpClient } from '@angular/common/http';
import { computed, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
	ProgressListener,
	withUploadProgress,
} from '@core/http/with-upload-progress';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { Role, UserProfile } from '@models/user.models';
import {
	catchError,
	map,
	Observable,
	of,
	shareReplay,
	switchMap,
	tap,
} from 'rxjs';

@Injectable({
	providedIn: 'root',
})
export class UserService {
	private http = inject(HttpClient);
	private userTokenService = inject(UserTokenService);

	private readonly accountId = computed(() =>
		this.userTokenService.hasValidAccessTokenSignal()
			? this.userTokenService.userIdSignal()
			: null,
	);

	private _profile = signal<UserProfile | null>(null);
	// Compara a conta na leitura: os effects só rodam depois da troca de token.
	public readonly profileSignal = computed(() => {
		const profile = this._profile();
		return profile?.id === this.accountId() ? profile : null;
	});

	private profileRequest: {
		accountId: string | null;
		response$: Observable<UserProfile | null>;
	} | null = null;

	constructor() {
		toObservable(this.accountId).subscribe((accountId) => {
			if (!accountId) {
				this.profileRequest = null;
				this._profile.set(null);
			}
			this.loadCurrentProfile().subscribe();
		});
	}

	/** Chamadas simultâneas da mesma conta compartilham a requisição em andamento. */
	fetchMe(): Observable<UserProfile | null> {
		const accountId = this.accountId();
		if (this.profileRequest?.accountId === accountId) {
			return this.profileRequest.response$;
		}

		const settle = (profile: UserProfile | null) => {
			const replaced = this.profileRequest !== request;
			if (!replaced) this.profileRequest = null;
			// Quem esperava uma resposta vencida segue para o perfil da conta atual.
			if (replaced || accountId !== this.accountId()) {
				return this.loadCurrentProfile();
			}
			this._profile.set(profile);
			return of(profile);
		};
		const request = {
			accountId,
			response$: this.http.get<{ data: UserProfile }>('/users/me').pipe(
				map((res) => res.data),
				catchError(() => of(null)),
				switchMap(settle),
				shareReplay({ bufferSize: 1, refCount: false }),
			),
		};
		this.profileRequest = request;
		return request.response$;
	}

	private loadCurrentProfile(): Observable<UserProfile | null> {
		const profile = this.profileSignal();
		return profile || !this.accountId() ? of(profile) : this.fetchMe();
	}

	hasPermission(permission: string | string[]): boolean {
		const profile = this.profileSignal();
		if (!profile) return false;

		// Admin bypassing permissions just in case
		if (profile.roles?.some((role) => role.name === Role.ADMIN))
			return true;

		const permissionsToCheck = Array.isArray(permission)
			? permission
			: [permission];

		return permissionsToCheck.some((p) => profile.permissions?.includes(p));
	}

	updateProfile(data: { userName?: string; name?: string }) {
		return this.http.patch<{ data: UserProfile }>('/users', data).pipe(
			map((res) => res.data),
			tap((profile) => this.mergeProfile(profile)),
		);
	}

	uploadAvatar(file: File, onProgress?: ProgressListener) {
		const formData = new FormData();
		formData.append('file', file);

		return this.http
			.patch<{ data: UserProfile }>('/users/me/avatar', formData, {
				observe: 'events',
				reportUploadProgress: true,
			})
			.pipe(
				withUploadProgress(onProgress),
				map((res) => res.data),
				tap((profile) => this.mergeProfile(profile)),
			);
	}

	uploadBanner(file: File, onProgress?: ProgressListener) {
		const formData = new FormData();
		formData.append('file', file);

		return this.http
			.patch<{ data: UserProfile }>('/users/me/banner', formData, {
				observe: 'events',
				reportUploadProgress: true,
			})
			.pipe(
				withUploadProgress(onProgress),
				map((res) => res.data),
				tap((profile) => this.mergeProfile(profile)),
			);
	}

	/** Só o GET /users/me traz as permissões; as respostas de PATCH vêm sem elas. */
	private mergeProfile(update: UserProfile) {
		const current = this._profile();
		if (current?.id === update.id) {
			const { permissions } = current;
			this._profile.set({ ...current, ...update, permissions });
		} else if (update.id === this.accountId()) {
			// Uma requisição em andamento pode ter lido o perfil antes da alteração.
			this.profileRequest = null;
			this.fetchMe().subscribe();
		}
	}
}
