import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookInteractionService } from '@features/books/services/book-interaction.service';
import { BookReview } from '@models/book-interaction.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of } from 'rxjs';
import type { MockedObject } from 'vitest';
import { BookReviewsListComponent } from './book-reviews-list.component';

describe('BookReviewsListComponent', () => {
	let component: BookReviewsListComponent;
	let fixture: ComponentFixture<BookReviewsListComponent>;
	let interactionService: MockedObject<BookInteractionService>;

	beforeEach(async () => {
		const spy = {
			getReviews: vi.fn().mockName('BookInteractionService.getReviews'),
		};

		await TestBed.configureTestingModule({
			imports: [BookReviewsListComponent, SharedTestingModule],
			providers: [{ provide: BookInteractionService, useValue: spy }],
		}).compileComponents();

		interactionService = TestBed.inject(
			BookInteractionService,
		) as MockedObject<BookInteractionService>;
		interactionService.getReviews.mockReturnValue(of([]));

		fixture = TestBed.createComponent(BookReviewsListComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('bookId', 'test-book-id');
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should load reviews on init', () => {
		expect(interactionService.getReviews).toHaveBeenCalledWith(
			'test-book-id',
		);
	});

	it('should render empty state when no reviews', () => {
		const compiled = fixture.nativeElement as HTMLElement;
		expect(compiled.querySelector('.empty-state')).toBeTruthy();
	});

	it('sums up the reviews with their average and count', () => {
		component.reviews.set([
			{ id: '1', rating: 5 },
			{ id: '2', rating: 4 },
			{ id: '3', rating: 4 },
		] as BookReview[]);
		expect(component.summary()).toBe('4,3 de 5 · 3 avaliações');

		component.reviews.set([{ id: '1', rating: 4 }] as BookReview[]);
		expect(component.summary()).toBe('4 de 5 · 1 avaliação');
	});
});
