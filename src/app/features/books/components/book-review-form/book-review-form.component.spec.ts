import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { BookInteractionService } from '@features/books/services/book-interaction.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of } from 'rxjs';
import type { MockedObject } from 'vitest';
import { BookReviewFormComponent } from './book-review-form.component';

describe('BookReviewFormComponent', () => {
	let component: BookReviewFormComponent;
	let fixture: ComponentFixture<BookReviewFormComponent>;
	let interactionService: MockedObject<BookInteractionService>;

	beforeEach(async () => {
		const spy = {
			review: vi.fn().mockName('BookInteractionService.review'),
		};

		await TestBed.configureTestingModule({
			imports: [
				BookReviewFormComponent,
				SharedTestingModule,
				ReactiveFormsModule,
			],
			providers: [{ provide: BookInteractionService, useValue: spy }],
		}).compileComponents();

		interactionService = TestBed.inject(
			BookInteractionService,
		) as MockedObject<BookInteractionService>;

		fixture = TestBed.createComponent(BookReviewFormComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('bookId', 'test-book-id');
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should update rating', () => {
		component.setRating(4);
		expect(component.reviewForm.get('rating')?.value).toBe(4);
	});

	it('should call review service on submit', () => {
		interactionService.review.mockReturnValue(of(undefined));
		component.reviewForm.patchValue({
			rating: 5,
			content: 'Excellent book!',
		});

		component.submitReview();

		expect(interactionService.review).toHaveBeenCalledWith('test-book-id', {
			rating: 5,
			content: 'Excellent book!',
		});
	});
});
