import { DatePipe, NgOptimizedImage } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	OnInit,
	signal,
} from '@angular/core';
import { BookInteractionService } from '@features/books/services/book-interaction.service';
import { BookReview } from '@models/book-interaction.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

const averageFormat = new Intl.NumberFormat('pt-BR', {
	maximumFractionDigits: 1,
});

@Component({
	selector: 'app-book-reviews-list',
	imports: [IconsComponent, DatePipe, NgOptimizedImage],
	templateUrl: './book-reviews-list.component.html',
	styleUrl: './book-reviews-list.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookReviewsListComponent implements OnInit {
	private readonly interactionService = inject(BookInteractionService);

	bookId = input.required<string>();
	reviews = signal<BookReview[]>([]);
	isLoading = signal(true);
	readonly stars = [1, 2, 3, 4, 5];

	summary = computed(() => {
		const reviews = this.reviews();
		if (reviews.length === 0) return null;

		const total = reviews.reduce((sum, { rating }) => sum + rating, 0);
		const average = averageFormat.format(total / reviews.length);
		return reviews.length === 1
			? `${average} de 5 · 1 avaliação`
			: `${average} de 5 · ${reviews.length} avaliações`;
	});

	ngOnInit() {
		this.loadReviews();
	}

	loadReviews() {
		this.isLoading.set(true);
		this.interactionService.getReviews(this.bookId()).subscribe({
			next: (reviews) => {
				this.reviews.set(reviews);
				this.isLoading.set(false);
			},
			error: (err) => {
				console.error('Error loading reviews:', err);
				this.isLoading.set(false);
			},
		});
	}
}
