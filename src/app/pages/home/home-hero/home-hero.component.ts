import { NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BookSummary } from '@models/book.models';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { HeroAction, HeroProgress } from '../home.models';

/** Longest title that fits in two lines at the larger font size. */
const SHORT_TITLE_LENGTH = 28;

/**
 * Hero shared by the featured carousel and by "Continue de onde parou", so
 * that both take the same space and one can replace the other.
 */
@Component({
	selector: 'app-home-hero',
	imports: [RouterLink, NgOptimizedImage, ImageFallbackDirective],
	templateUrl: './home-hero.component.html',
	styleUrl: './home-hero.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeHeroComponent {
	book = input.required<BookSummary>();
	eyebrow = input<string>();
	description = input<string>();
	/** Replaces the description on small screens. */
	compactDescription = input<string>();
	progress = input<HeroProgress | null>();
	primaryAction = input.required<HeroAction>();
	/** Not shown on small screens. */
	secondaryAction = input<HeroAction>();
	/** Fades the cover in, for books that replace one already on screen. */
	animated = input(false);

	hasLongTitle = computed(
		() => this.book().title.length > SHORT_TITLE_LENGTH,
	);
}
