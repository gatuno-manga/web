import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PublicUserSavedPage } from '@models/public-user.models';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';

@Component({
	selector: 'app-saved-page-card',
	imports: [RouterLink, ChapterIndexPipe, ImageFallbackDirective],
	templateUrl: './saved-page-card.component.html',
	styleUrl: './saved-page-card.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedPageCardComponent {
	savedPage = input.required<PublicUserSavedPage>();

	/** The reader has no address for a page, so the card opens its chapter. */
	link = computed(() => {
		const { book, chapter } = this.savedPage();
		return book && chapter ? ['/books', book.id, chapter.id] : null;
	});
}
