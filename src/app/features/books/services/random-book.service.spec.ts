import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { NotificationService } from '@core/services/notification/notification.service';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { BookService } from './book.service';
import { RandomBookService } from './random-book.service';

describe('RandomBookService', () => {
	let service: RandomBookService;
	let bookService: MockedObject<BookService>;
	let notificationService: MockedObject<NotificationService>;
	let router: MockedObject<Router>;

	beforeEach(() => {
		bookService = {
			randomBook: vi.fn().mockName('BookService.randomBook'),
		} as unknown as MockedObject<BookService>;
		notificationService = {
			info: vi.fn().mockName('NotificationService.info'),
			error: vi.fn().mockName('NotificationService.error'),
		} as unknown as MockedObject<NotificationService>;
		router = {
			navigate: vi.fn().mockName('Router.navigate'),
		} as unknown as MockedObject<Router>;
		TestBed.configureTestingModule({
			providers: [
				{ provide: BookService, useValue: bookService },
				{ provide: NotificationService, useValue: notificationService },
				{ provide: Router, useValue: router },
			],
		});
		service = TestBed.inject(RandomBookService);
	});

	it('opens a book drawn among those that match the filters', () => {
		bookService.randomBook.mockReturnValue(of({ id: 'b1' }));

		service.open({ search: 'solo' });

		expect(bookService.randomBook).toHaveBeenCalledWith({ search: 'solo' });
		expect(router.navigate).toHaveBeenCalledWith(['/books', 'b1']);
	});

	it('tells that no book matches, instead of seeming to do nothing', () => {
		bookService.randomBook.mockReturnValue(
			throwError(() => new HttpErrorResponse({ status: 404 })),
		);

		service.open();

		expect(notificationService.info).toHaveBeenCalled();
		expect(notificationService.error).not.toHaveBeenCalled();
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it('does not take a failure for an empty result', () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		bookService.randomBook.mockReturnValue(
			throwError(() => new HttpErrorResponse({ status: 500 })),
		);

		service.open();

		expect(notificationService.error).toHaveBeenCalled();
		expect(notificationService.info).not.toHaveBeenCalled();
	});
});
