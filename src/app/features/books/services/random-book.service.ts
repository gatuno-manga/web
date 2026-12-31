import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NotificationService } from '@core/services/notification/notification.service';
import { BookPageOptions } from '@models/book.models';
import { BookService } from './book.service';

@Injectable({ providedIn: 'root' })
export class RandomBookService {
	private readonly bookService = inject(BookService);
	private readonly notificationService = inject(NotificationService);
	private readonly router = inject(Router);

	/** Opens a random book among those that match `options`. */
	open(options?: BookPageOptions) {
		this.bookService.randomBook(options).subscribe({
			next: (book) => {
				this.router.navigate(['/books', book.id]);
			},
			error: (error: HttpErrorResponse) => {
				if (error.status === HttpStatusCode.NotFound) {
					this.notificationService.info(
						'Nenhum livro encontrado com esses filtros.',
					);
					return;
				}
				console.error('Erro ao buscar livro aleatório:', error);
				this.notificationService.error(
					'Não foi possível sortear um livro. Tente novamente.',
				);
			},
		});
	}
}
