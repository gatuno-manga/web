import { Location } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { BookList } from '@models/book.models';
import { ContextMenuItem } from '@models/context-menu.models';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { firstValueFrom } from 'rxjs';
import { BookService } from './book.service';
import { BookDeletedError, DownloadService } from './download.service';

type MenuBook = Pick<BookList, 'id' | 'title' | 'description'>;

/**
 * Context menu of a book card. Each card provides its own instance, because the
 * download state belongs to a single book.
 */
@Injectable()
export class BookMenuService {
	private contextMenuService = inject(ContextMenuService);
	private downloadService = inject(DownloadService);
	private ongoingWork = inject(OngoingWorkService);
	private modalService = inject(ModalNotificationService);
	private notificationService = inject(NotificationService);
	private bookService = inject(BookService);
	private chapterService = inject(ChapterService);
	private userTokenService = inject(UserTokenService);
	private router = inject(Router);
	private location = inject(Location);

	isDownloaded = signal(false);
	isDownloadingBook = signal(false);
	downloadingTotalChapters = signal(0);
	downloadingCurrentChapter = signal(0);
	/** Only the latest download of the card owns the progress above. */
	private latestRun = 0;

	open(event: MouseEvent, book: MenuBook) {
		event.preventDefault();
		event.stopPropagation();

		const items: ContextMenuItem[] = [
			{
				label: 'Abrir em nova aba',
				icon: 'link',
				action: () => {
					const urlTree = this.router.createUrlTree([
						'/books',
						book.id,
					]);
					const url = this.location.prepareExternalUrl(
						this.router.serializeUrl(urlTree),
					);
					window.open(window.location.origin + url, '_blank');
				},
			},
			{
				label: 'Baixar Livro',
				icon: 'download',
				action: () => this.downloadBook(book),
			},
			{
				label: 'Compartilhar',
				icon: 'share',
				action: () => this.shareBook(book),
			},
		];

		if (this.userTokenService.isAdminSignal()) {
			items.push(
				{ type: 'separator' },
				{
					label: 'Corrigir Capas',
					icon: 'refresh-ccw',
					action: () => this.fixCovers(book),
				},
			);
		}

		// Check if book has saved chapters to add delete option
		this.downloadService.hasSavedChapters(book.id).then((hasChapters) => {
			if (hasChapters) {
				items.push(
					{ type: 'separator' },
					{
						label: 'Excluir Download',
						icon: 'trash',
						danger: true,
						action: () => this.deleteDownloadedBook(book),
					},
				);
			}
			this.contextMenuService.open(event, items);
		});
	}

	private downloadBook(book: MenuBook) {
		this.modalService.show(
			'Salvar para ler sem internet?',
			`Baixa todos os capítulos de “${book.title}” neste aparelho. Pode demorar.`,
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Salvar',
					type: 'primary',
					callback: () =>
						this.ongoingWork.track(() =>
							this.confirmDownloadBook(book),
						),
				},
			],
			'info',
		);
	}

	private async confirmDownloadBook(book: MenuBook) {
		let run = 0;
		const isLatest = () => run === this.latestRun;
		const finish = async () => {
			if (isLatest()) this.isDownloadingBook.set(false);
			this.isDownloaded.set(
				await this.downloadService.isBookDownloaded(book.id),
			);
		};

		try {
			this.modalService.show(
				'Preparando o download',
				`Buscando os capítulos de “${book.title}”.`,
				[],
				'info',
			);

			// We need the full book details to download properly if we only have BookList
			// But the download takes 'Book' which has 'chapters'.
			// BookList doesn't have chapters.
			// So we fetch chapters.
			const [download, chapters] = await Promise.all([
				this.downloadService.startBookDownload(book.id),
				firstValueFrom(this.bookService.getAllChapters(book.id)),
			]);

			if (chapters.length === 0) {
				this.modalService.show(
					'Nenhum capítulo ainda',
					'Este livro ainda não tem capítulos para ler ou baixar.',
					[{ label: 'Entendi', type: 'primary' }],
					'info',
				);
				return;
			}

			// Convert BookList to Book-like object or fetch full book if needed.
			// Ideally we should fetch full book metadata.
			const fullBook = await firstValueFrom(
				this.bookService.getBook(book.id),
			);
			if (!fullBook) throw new Error('Book not found');

			this.modalService.close(); // Close the initial 'Aguarde' modal or confirmation modal if any
			run = ++this.latestRun;
			this.isDownloadingBook.set(true);
			this.downloadingTotalChapters.set(chapters.length);
			this.downloadingCurrentChapter.set(0);

			this.notificationService.info(
				`Baixando ${chapters.length} capítulos em segundo plano.`,
				'Download iniciado',
			);

			// Background download logic similar to BookComponent
			const delay = (ms: number) =>
				new Promise((resolve) => setTimeout(resolve, ms));

			let currentIdx = 0;
			let downloadedCount = 0;
			let alreadySavedCount = 0;
			for (const chapterInfo of chapters) {
				if (isLatest()) this.downloadingCurrentChapter.set(currentIdx);
				try {
					const isDownloaded =
						await this.downloadService.isChapterDownloaded(
							chapterInfo.id,
						);
					if (isDownloaded) {
						alreadySavedCount++;
						currentIdx++;
						continue;
					}

					const fullChapter = await firstValueFrom(
						this.chapterService.getChapter(chapterInfo.id),
					);
					if (!fullChapter) {
						currentIdx++;
						continue;
					}

					const complete = await download(fullBook, fullChapter);
					if (complete) downloadedCount++;
					currentIdx++;
					await delay(500); // Small delay to be nice
				} catch (e) {
					if (e instanceof BookDeletedError) {
						await finish();
						return;
					}
					console.error('Error downloading chapter', e);
				}
			}

			if (isLatest()) this.downloadingCurrentChapter.set(chapters.length);
			this.modalService.close();
			await finish();

			const incompleteCount =
				chapters.length - alreadySavedCount - downloadedCount;
			if (incompleteCount > 0) {
				this.notificationService.warning(
					`${incompleteCount} capítulo(s) de "${book.title}" não foram baixados por inteiro. Baixe o livro de novo para continuar de onde parou.`,
					'Download incompleto',
				);
				return;
			}
			this.notificationService.success(
				`${downloadedCount} novos capítulos baixados de "${book.title}".`,
				'Download concluído',
			);
		} catch (e) {
			console.error('Error starting download', e);
			if (isLatest()) this.isDownloadingBook.set(false);
			this.modalService.show(
				'O download não começou',
				'Confira a internet e tente de novo.',
				[{ label: 'Entendi', type: 'primary' }],
				'error',
			);
		}
	}

	private deleteDownloadedBook(book: MenuBook) {
		this.modalService.show(
			'Excluir o download?',
			`Os capítulos de “${book.title}” saem deste aparelho.`,
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Excluir',
					type: 'danger',
					callback: async () => {
						await this.downloadService.deleteBook(book.id);
						this.modalService.close();
						this.isDownloaded.set(
							await this.downloadService.isBookDownloaded(
								book.id,
							),
						);
						this.notificationService.success(
							'Livro removido dos downloads.',
						);
					},
				},
			],
			'warning',
		);
	}

	private shareBook(book: MenuBook) {
		const url = `${window.location.origin}/books/${book.id}`;
		if (navigator.share) {
			navigator
				.share({
					title: book.title,
					text: book.description,
					url: url,
				})
				.catch(console.error);
		} else {
			navigator.clipboard.writeText(url).then(() => {
				this.notificationService.success(
					'Link copiado para a área de transferência.',
					'Link copiado',
				);
			});
		}
	}

	private fixCovers(book: MenuBook) {
		this.modalService.show(
			'Corrigir todas as capas?',
			`O sistema tenta baixar de novo as capas de “${book.title}”.`,
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Corrigir',
					type: 'primary',
					callback: () => {
						this.bookService.fixAllCovers(book.id).subscribe({
							next: () => {
								this.notificationService.success(
									'Tarefa de correção de capas agendada.',
									'Processando',
								);
								this.modalService.close();
							},
							error: (err) => {
								console.error('Error fixing covers:', err);
								this.notificationService.error(
									'Erro ao agendar correção de capas.',
								);
								this.modalService.close();
							},
						});
					},
				},
			],
			'info',
		);
	}
}
