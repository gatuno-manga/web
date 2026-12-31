import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
	computed,
	DestroyRef,
	effect,
	Injectable,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { LocalStorageService } from '@core/services/storage/local-storage.service';

export type MotionPreference = 'auto' | 'reduced' | 'full';

/** Also read by the script in `index.html`, before the first paint. */
const MOTION_KEY = 'motion';

@Injectable({
	providedIn: 'root',
})
export class MotionService {
	private readonly localStorage = inject(LocalStorageService);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly deviceReduces = signal(false);

	readonly preference = signal<MotionPreference>(this.load());

	/** Whether animations are replaced by a direct change. */
	readonly reduced = computed(() =>
		this.preference() === 'auto'
			? this.deviceReduces()
			: this.preference() === 'reduced',
	);

	constructor() {
		if (!this.isBrowser) return;

		const query = window.matchMedia('(prefers-reduced-motion: reduce)');
		const update = () => this.deviceReduces.set(query.matches);
		update();
		query.addEventListener('change', update);
		inject(DestroyRef).onDestroy(() =>
			query.removeEventListener('change', update),
		);

		const root = inject(DOCUMENT).documentElement;
		effect(() => {
			const preference = this.preference();
			if (preference === 'auto') {
				root.removeAttribute('data-motion');
			} else {
				root.setAttribute('data-motion', preference);
			}
		});
	}

	setPreference(preference: MotionPreference): void {
		this.preference.set(preference);
		this.localStorage.set(MOTION_KEY, preference);
	}

	/** For an on/off control: off goes back to the device, unless it also reduces. */
	setReduced(reduced: boolean): void {
		if (reduced) this.setPreference('reduced');
		else this.setPreference(this.deviceReduces() ? 'full' : 'auto');
	}

	private load(): MotionPreference {
		const saved = this.localStorage.get<string>(MOTION_KEY);
		if (saved === 'auto' || saved === 'reduced' || saved === 'full') {
			return saved;
		}

		// The option used to belong to the reader only.
		const reader = this.localStorage.get<{ reduceMotion?: boolean }>(
			'reader-settings',
		);
		if (!reader?.reduceMotion) return 'auto';
		this.localStorage.set(MOTION_KEY, 'reduced');
		return 'reduced';
	}
}
