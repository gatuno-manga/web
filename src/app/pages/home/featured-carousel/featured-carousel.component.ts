import { isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	model,
	PLATFORM_ID,
	signal,
	untracked,
} from '@angular/core';
import { MotionService } from '@core/services/theme/motion.service';
import { BookSummary } from '@models/book.models';
import { HomeHeroComponent } from '../home-hero/home-hero.component';

const SLIDE_DURATION_MS = 8000;

@Component({
	selector: 'app-featured-carousel',
	imports: [HomeHeroComponent],
	templateUrl: './featured-carousel.component.html',
	styleUrl: './featured-carousel.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'region',
		'aria-roledescription': 'carrossel',
		'aria-label': 'Livros em destaque',
		'(mouseenter)': 'hovered.set(true)',
		'(mouseleave)': 'hovered.set(false)',
		'(focusin)': 'focused.set(true)',
		'(focusout)': 'focused.set(false)',
	},
})
export class FeaturedCarouselComponent {
	books = input.required<BookSummary[]>();
	index = model(0);

	current = computed(
		() => this.books()[this.index()] ?? this.books()[0] ?? null,
	);

	protected hovered = signal(false);
	protected focused = signal(false);
	protected hasMoved = signal(false);
	/** Choosing a slide by hand ends the automatic rotation. */
	private chosen = signal(false);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly motion = inject(MotionService);

	rotating = computed(
		() =>
			this.isBrowser &&
			!this.motion.reduced() &&
			this.books().length > 1 &&
			!this.hovered() &&
			!this.focused() &&
			!this.chosen(),
	);

	constructor() {
		effect((onCleanup) => {
			if (!this.rotating()) return;

			const next = (this.index() + 1) % this.books().length;
			const cover = untracked(this.books)[next].cover;
			let cancelled = false;
			const timer = setTimeout(async () => {
				await loadImage(cover);
				if (!cancelled) this.show(next);
			}, SLIDE_DURATION_MS);

			onCleanup(() => {
				cancelled = true;
				clearTimeout(timer);
			});
		});
	}

	choose(index: number) {
		this.chosen.set(true);
		this.show(index);
	}

	private show(index: number) {
		this.hasMoved.set(true);
		this.index.set(index);
	}
}

/** Covers are only downloaded when their slide is about to appear. */
async function loadImage(url: string | null) {
	if (!url) return;
	const image = new Image();
	image.src = url;
	try {
		await image.decode();
	} catch {
		// A broken cover must not stop the rotation.
	}
}
