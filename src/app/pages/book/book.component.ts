import { isPlatformBrowser, Location } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	OnDestroy,
	OnInit,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { environment } from '@environments/environment';
import { InfoBookComponent } from '@features/books/components/info-book/info-book.component';
import { BookService } from '@features/books/services/book.service';
import { BookInteractionService } from '@features/books/services/book-interaction.service';
import {
	BookDeletedError,
	BookDownload,
	DownloadService,
} from '@features/books/services/download.service';
import { DownloadManagerService } from '@features/books/services/download-manager.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { UnifiedReadingProgressService } from '@features/reading/services/unified-reading-progress.service';
import {
	countReadChapters,
	ReadCount,
} from '@features/reading/utils/read-count';
import { UserService } from '@features/user/services/user.service';
import {
	BookBasic,
	Chapter,
	Chapterlist,
	ScrapingStatus,
} from '@models/book.models';
import { HasPermissionDirective } from '@shared/directives/has-permission.directive';
import { TooltipDirective } from '@shared/ui/atoms/tooltip/tooltip.directive';
import { ChapterIndexPipe } from '@shared/utils/pipes/chapter-index.pipe';
import { FlagPipe } from '@shared/utils/pipes/flag.pipe';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { BlurhashComponent } from '@ui/molecules/blurhash/blurhash.component';
import {
	AddToCollectionModalComponent,
	BookDownloadModalComponent,
	BookDownloadResult,
} from '@ui/molecules/notification/custom-components';
import {
	BookEditModalComponent,
	BookEditSaveEvent,
} from '@ui/molecules/notification/custom-components/book-edit-modal/book-edit-modal.component';
import { MarkdownComponent, provideMarkdown } from 'ngx-markdown';
import { firstValueFrom, Subscription } from 'rxjs';

/** Titles longer than this take a smaller font. */
const LONG_TITLE_LENGTH = 40;

@Component({
	selector: 'app-book',
	imports: [
		RouterModule,
		IconsComponent,
		InfoBookComponent,
		ButtonComponent,
		IconButtonComponent,
		MarkdownComponent,
		BlurhashComponent,
		FlagPipe,
		TooltipDirective,
		HasPermissionDirective,
		ImageFallbackDirective,
	],
	providers: [provideMarkdown(), ChapterIndexPipe],
	templateUrl: './book.component.html',
	styleUrl: './book.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'(document:click)': 'onDocumentClick()',
	},
})
export class BookComponent implements OnInit, OnDestroy {
	book = signal<BookBasic | undefined>(undefined);
	public userTokenService = inject(UserTokenService);
	admin = computed(() => this.userTokenService.isAdminSignal());
	isLoggedIn = computed(() =>
		this.userTokenService.hasValidAccessTokenSignal(),
	);
	isLoading = signal(true);
	isImageLoaded = signal(false);
	isFavorited = signal(false);
	isSubscribed = signal(false);
	hasReadPartially = signal(false);
	private wsSubscription?: Subscription;
	private coverUrl?: string;

	onImageLoad() {
		this.isImageLoaded.set(true);
	}

	// Estado para "Continue lendo"
	lastReadChapterId: string | null = null;
	lastReadPage = 0;
	firstChapterId: string | null = null;
	private sortedChapters: Chapterlist[] = [];

	/** Index of the chapter that "Continuar" opens, once it is known. */
	private resumeIndex = signal<number | null>(null);
	readCount = signal<ReadCount | null>(null);

	readingLabel = computed(() => {
		if (!this.hasReadPartially()) return 'Começar a ler';

		const index = this.resumeIndex();
		return index === null
			? 'Continuar'
			: `Continuar · Cap. ${this.chapterIndexPipe.transform(index)}`;
	});

	// Estado para dropdown de opções
	showOptionsDropdown = signal(false);
	showAdminDropdown = signal(false);

	hasSavedChapters = signal(false);

	public userService = inject(UserService);
	private metaService = inject(MetaDataService);
	private modalService = inject(ModalNotificationService);
	private notificationService = inject(NotificationService);
	private bookService = inject(BookService);
	private interactionService = inject(BookInteractionService);
	private activatedRoute = inject(ActivatedRoute);
	private router = inject(Router);
	private wsService = inject(MqttService);
	private downloadService = inject(DownloadService);
	private ongoingWork = inject(OngoingWorkService);
	private readingProgressService = inject(UnifiedReadingProgressService);
	private chapterService = inject(ChapterService);
	private sensitiveContentService = inject(SensitiveContentService);
	private location = inject(Location);
	private chapterIndexPipe = inject(ChapterIndexPipe);
	private platformId = inject(PLATFORM_ID);
	private destroyRef = inject(DestroyRef);
	private env = inject(ENVIRONMENT, { optional: true });

	goBack() {
		this.location.back();
	}

	onDocumentClick() {
		this.closeOptionsDropdown();
		this.closeAdminDropdown();
	}

	private routeSub?: Subscription;

	ngOnInit() {
		this.routeSub = this.activatedRoute.paramMap.subscribe((params) => {
			const id = params.get('id');
			if (!id) {
				this.router.navigate(['/books']);
				return;
			}
			this.loadBook(id);
		});
	}

	private loadBook(id: string) {
		this.isLoading.set(true);
		this.book.set(undefined); // Reseta o livro para forçar a recriação do app-info-book
		this.wsSubscription?.unsubscribe();
		this.resetReadingState();

		this.bookService.getBook(id).subscribe({
			next: (book) => {
				if (!book) {
					this.router.navigate(['/books']);
					return;
				}

				// Security check: Verify if book's sensitive content is allowed
				if (
					!this.sensitiveContentService.isAllowed(
						book.sensitiveContent,
					)
				) {
					this.notificationService.error(
						'Conteúdo restrito',
						'Este livro contém conteúdo que você restringiu em suas configurações.',
					);
					this.router.navigate(['/books']);
					return;
				}

				this.book.set(book);
				this.isFavorited.set(!!book.isFavorited);
				this.isSubscribed.set(!!book.isSubscribed);
				this.setMetaData();
				this.isLoading.set(false);

				// Verifica se o livro está baixado
				this.checkBookDownloaded();

				// Carrega o último progresso de leitura
				this.loadLastReadingProgress();

				// Conecta ao WebSocket apenas se autenticado
				if (this.userTokenService.hasValidAccessTokenSignal()) {
					this.setupWebSocket(book.id);
				}
			},
			error: async () => {
				if (!isPlatformBrowser(this.platformId)) {
					// Prevent SSR from redirecting. Let the client hydrate and retry fetching the book.
					return;
				}
				try {
					const offlineBook = await this.downloadService.getBook(id);
					if (this.destroyRef.destroyed) return;
					if (offlineBook) {
						if (this.coverUrl) URL.revokeObjectURL(this.coverUrl);
						this.coverUrl = URL.createObjectURL(offlineBook.cover);

						this.book.set({
							id: offlineBook.id,
							title: offlineBook.title,
							cover: this.coverUrl,
							description: offlineBook.description,
							publication: offlineBook.publication,
							scrapingStatus: ScrapingStatus.READY,
							autoUpdate: false,
							tags: offlineBook.tags,
							sensitiveContent: offlineBook.sensitiveContent,
							totalChapters: offlineBook.totalChapters,
							authors: offlineBook.authors || [],
							blurHash: offlineBook.blurHash,
							dominantColor: offlineBook.dominantColor,
						});
						this.isLoading.set(false);
						this.setMetaData();

						// Tenta carregar capítulos offline para habilitar "Começar a ler"
						this.loadOfflineChapters();
						this.checkBookDownloaded();
					} else {
						this.router.navigate(['/books']);
					}
				} catch (_e) {
					this.router.navigate(['/books']);
				}
			},
		});
	}

	private async loadOfflineChapters() {
		try {
			const bookId = this.book()?.id;
			if (!bookId) return;

			const offlineChapters =
				await this.downloadService.getChaptersByBook(bookId);
			if (offlineChapters && offlineChapters.length > 0) {
				const chapters: Chapterlist[] = offlineChapters.map((oc) => ({
					id: oc.id,
					title: oc.title,
					index: oc.index,
					originalUrl: '',
					scrapingStatus: ScrapingStatus.READY,
					read: false,
				}));

				this.sortedChapters = [...chapters].sort(
					(a, b) => a.index - b.index,
				);
				this.firstChapterId = this.sortedChapters[0].id;
			}
		} catch (error) {
			console.error('Erro ao carregar capítulos offline:', error);
		}
	}

	ngOnDestroy() {
		this.routeSub?.unsubscribe();
		// Limpa a inscrição do WebSocket
		this.wsSubscription?.unsubscribe();
		const bookId = this.book()?.id;
		if (bookId) {
			// wsSubscription.unsubscribe() cleans up the observables internally.
		}
		if (this.coverUrl) {
			URL.revokeObjectURL(this.coverUrl);
		}
	}

	private setupWebSocket(bookId: string) {
		// Conecta se ainda não estiver conectado
		if (!this.wsService.isConnected()) {
			this.wsService.connect();
		}

		// Observa eventos do livro
		this.wsSubscription = this.wsService
			.watchBook(bookId)
			.subscribe((typedEvent) => {
				console.log(
					'📡 Evento recebido:',
					typedEvent.type,
					typedEvent.data,
				);

				switch (typedEvent.type) {
					case 'book.updated':
						// Atualiza informações do livro
						this.book.update((b) =>
							b
								? {
										...b,
										title: (
											typedEvent.data as { title: string }
										).title,
									}
								: b,
						);
						console.log('✅ Livro atualizado em tempo real');
						break;

					case 'chapters.updated':
						// Atualiza capítulos
						console.log('✅ Capítulos atualizados em tempo real');
						// Recarrega o livro para obter os capítulos atualizados
						this.refreshBook();
						break;

					case 'chapter.scraping.started':
						console.log(
							'🔄 Scraping iniciado para capítulo:',
							(typedEvent.data as { chapterId: string })
								.chapterId,
						);
						break;

					case 'chapter.scraping.completed':
						console.log(
							'✅ Scraping completo! Páginas:',
							(typedEvent.data as { pagesCount: number })
								.pagesCount,
						);
						this.refreshBook();
						break;

					case 'chapter.scraping.failed':
						console.error(
							'❌ Scraping falhou:',
							(typedEvent.data as { error: string }).error,
						);
						break;

					case 'cover.selected':
						// Atualiza capa
						this.refreshBook();
						break;
				}
			});
	}

	public refreshBook() {
		const bookId = this.book()?.id;
		if (bookId) {
			this.bookService.getBook(bookId).subscribe({
				next: (book) => {
					if (book) {
						this.book.set(book);
						console.log('♻️ Livro recarregado');
					}
				},
			});
		}
	}

	setMetaData() {
		const b = this.book();
		if (!b) return;
		const configuredBase = (
			this.env?.publicURL ??
			environment.publicURL ??
			''
		).trim();
		const base =
			configuredBase ||
			(isPlatformBrowser(this.platformId) ? window.location.origin : '');
		const normalizedBase = base.trim().replace(/\/+$/, '');
		const url = normalizedBase
			? `${normalizedBase}/books/${b.id}`
			: `/books/${b.id}`;

		this.metaService.setMetaData({
			title: b.title,
			description: b.description,
			image: b.cover,
			url,
		});
	}

	authorNames = computed(() => {
		return (
			this.book()
				?.authors?.map((author) => author.name)
				.join(', ') || ''
		);
	});

	hasLongTitle = computed(
		() => (this.book()?.title.length ?? 0) > LONG_TITLE_LENGTH,
	);

	facts = computed(() => {
		const { publication, totalChapters } = this.book() ?? {};
		const facts: string[] = [];
		if (publication) facts.push(String(publication));
		if (totalChapters != null) {
			facts.push(
				totalChapters === 1
					? '1 capítulo'
					: `${totalChapters} capítulos`,
			);
		}
		return facts;
	});

	openBookEditModal() {
		const book = this.book();
		if (!book) return;

		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: BookEditModalComponent,
			componentData: {
				book: book,
				close: (result: BookEditSaveEvent | null) => {
					this.modalService.close();
					if (result) {
						this.onBookEditSave(result);
					}
				},
			},
			useBackdrop: true,
			backdropOpacity: 0.5,
			size: 'extra-large',
		});
	}

	onBookEditSave(event: BookEditSaveEvent) {
		this.bookService.updateBook(event.id, event.data).subscribe({
			next: () => {
				this.notificationService.success(
					'Livro atualizado com sucesso!',
				);
				this.refreshBook();
			},
			error: (err) => {
				console.error('Error updating book:', err);
				this.notificationService.error('Erro ao atualizar livro.');
			},
		});
	}

	fixBook() {
		const b = this.book();
		if (b) {
			this.modalService.show(
				'Consertar Livro',
				`Você tem certeza que deseja consertar o livro "${b.title}"?`,
				[
					{
						label: 'Cancelar',
						type: 'primary',
					},
					{
						label: 'Consertar',
						type: 'danger',
						callback: () => {
							this.confirmFixBook();
						},
					},
				],
				'warning',
			);
		}
	}

	confirmFixBook() {
		const bookId = this.book()?.id;
		if (bookId) {
			this.bookService.fixBook(bookId).subscribe(() => {
				this.router.navigate(['../'], {
					relativeTo: this.activatedRoute,
				});
			});
		}
	}

	resetBook() {
		const b = this.book();
		if (b) {
			this.modalService.show(
				'Redefinir Livro',
				`Você tem certeza que deseja redefinir o livro "${b.title}"? Esta ação não pode ser desfeita.`,
				[
					{
						label: 'Cancelar',
						type: 'primary',
					},
					{
						label: 'Redefinir',
						type: 'danger',
						callback: () => {
							this.confirmResetBook();
						},
					},
				],
				'warning',
			);
		}
	}

	confirmResetBook() {
		const bookId = this.book()?.id;
		if (bookId) {
			this.bookService.resetBook(bookId).subscribe(() => {
				this.router.navigate(['../'], {
					relativeTo: this.activatedRoute,
				});
			});
		}
	}

	forceCheckUpdates() {
		const b = this.book();
		if (b) {
			this.modalService.show(
				'Forçar Atualização',
				`Deseja forçar a verificação de atualizações para o livro "${b.title}"? Isso buscará novos capítulos na fonte original.`,
				[
					{
						label: 'Cancelar',
						type: 'primary',
					},
					{
						label: 'Atualizar',
						type: 'danger',
						callback: () => {
							this.confirmForceCheckUpdates();
						},
					},
				],
				'info',
			);
		}
	}

	confirmForceCheckUpdates() {
		const bookId = this.book()?.id;
		if (bookId) {
			this.bookService.checkUpdates(bookId).subscribe({
				next: () => {
					this.modalService.close();
					this.notificationService.success(
						'A verificação de atualizações foi agendada. Novos capítulos aparecerão automaticamente quando encontrados.',
						'Atualização Agendada',
					);
				},
				error: () => {
					this.modalService.close();
					this.notificationService.error(
						'Não foi possível agendar a verificação de atualizações.',
						'Erro',
					);
				},
			});
		}
	}

	toggleAutoUpdate() {
		const b = this.book();
		if (b) {
			const newState = !b.autoUpdate;
			const action = newState ? 'ativar' : 'desativar';
			this.modalService.show(
				`${newState ? 'Ativar' : 'Desativar'} Atualizações Automáticas`,
				`Deseja ${action} as atualizações automáticas para o livro "${b.title}"? ${newState ? 'O sistema verificará novos capítulos periodicamente.' : 'O livro não será mais verificado automaticamente.'}`,
				[
					{
						label: 'Cancelar',
						type: 'primary',
					},
					{
						label: newState ? 'Ativar' : 'Desativar',
						type: newState ? 'primary' : 'danger',
						callback: () => {
							this.confirmToggleAutoUpdate(newState);
						},
					},
				],
				'info',
			);
		}
	}

	confirmToggleAutoUpdate(enabled: boolean) {
		const b = this.book();
		if (b) {
			this.bookService.toggleAutoUpdate(b.id, enabled).subscribe({
				next: (response) => {
					this.modalService.close();
					this.book.update((curr) =>
						curr
							? { ...curr, autoUpdate: response.autoUpdate }
							: curr,
					);
					this.notificationService.success(
						`Atualizações automáticas ${enabled ? 'ativadas' : 'desativadas'} com sucesso.`,
						'Configuração Atualizada',
					);
				},
				error: () => {
					this.modalService.close();
					this.notificationService.error(
						'Não foi possível alterar a configuração de atualizações automáticas.',
						'Erro',
					);
				},
			});
		}
	}

	// ==================== CONTINUE LENDO ====================

	private resetReadingState() {
		this.lastReadChapterId = null;
		this.lastReadPage = 0;
		this.firstChapterId = null;
		this.sortedChapters = [];
		this.hasReadPartially.set(false);
		this.resumeIndex.set(null);
		this.readCount.set(null);
	}

	private async loadLastReadingProgress() {
		const bookId = this.book()?.id;
		if (!bookId) return;

		const progress =
			await this.readingProgressService.getLastProgressForBook(bookId);
		if (!progress || this.book()?.id !== bookId) return;

		this.lastReadChapterId = progress.chapterId;
		this.lastReadPage = progress.pageIndex;
		this.hasReadPartially.set(true);
		await this.loadReadingSummary(bookId);
	}

	private async loadReadingSummary(bookId: string) {
		const { chapter, nextChapterId } = await this.getTargetChapter();
		if (!chapter) return;

		const [resumed, readStates] = await Promise.all([
			nextChapterId ? this.fetchChapter(nextChapterId) : chapter,
			this.isLoggedIn()
				? firstValueFrom(this.bookService.getReadStates(bookId))
				: [],
		]);
		if (this.book()?.id !== bookId) return;

		if (resumed) this.resumeIndex.set(Number(resumed.index));
		this.readCount.set(countReadChapters(readStates, chapter.languageCode));
	}

	private async fetchChapter(id: string): Promise<Chapter | null> {
		try {
			return await firstValueFrom(this.chapterService.getChapter(id));
		} catch (error) {
			console.error('Erro ao carregar capítulo:', error);
			return null;
		}
	}

	async continueReading() {
		if (this.lastReadChapterId) {
			// Verificar se precisa ir para o próximo capítulo
			const targetChapter = await this.getTargetChapter();

			if (targetChapter.goToNext && targetChapter.nextChapterId) {
				// Usuário terminou o capítulo, vai para o próximo
				this.router.navigate([targetChapter.nextChapterId], {
					relativeTo: this.activatedRoute,
				});
			} else if (targetChapter.isLastPage) {
				// Usuário está na última página e não tem próximo capítulo, volta para o início
				this.router.navigate([this.lastReadChapterId], {
					relativeTo: this.activatedRoute,
					queryParams: { page: 0 },
				});
			} else {
				// Continua no capítulo atual
				this.router.navigate([this.lastReadChapterId], {
					relativeTo: this.activatedRoute,
					queryParams: { page: this.lastReadPage },
				});
			}
		} else {
			await this.ensureFirstChapterLoaded();

			if (this.firstChapterId) {
				this.router.navigate([this.firstChapterId], {
					relativeTo: this.activatedRoute,
				});
				return;
			}

			this.modalService.show(
				'Aviso',
				'Este livro ainda não possui capítulos disponíveis.',
				[{ label: 'Ok', type: 'primary' }],
				'info',
			);
		}
	}

	private async ensureFirstChapterLoaded() {
		const b = this.book();
		if (this.firstChapterId || !b) {
			return;
		}

		try {
			const chapters = await firstValueFrom(
				this.bookService.getAllChapters(b.id),
			);

			if (chapters.length > 0) {
				this.sortedChapters = [...chapters].sort(
					(a, b) => a.index - b.index,
				);
				this.firstChapterId = this.sortedChapters[0].id;
			}
		} catch (error) {
			console.error('Erro ao carregar primeiro capítulo:', error);
		}
	}

	private async getTargetChapter(): Promise<{
		chapter: Chapter | null;
		goToNext: boolean;
		nextChapterId: string | null;
		isLastPage: boolean;
	}> {
		// Busca o capítulo atual para saber o total de páginas
		const chapter = this.lastReadChapterId
			? await this.fetchChapter(this.lastReadChapterId)
			: null;

		if (!chapter) {
			return {
				chapter: null,
				goToNext: false,
				nextChapterId: null,
				isLastPage: false,
			};
		}

		const totalPages = chapter.pages?.length || 0;
		const isLastPage = this.lastReadPage >= totalPages - 1;

		if (isLastPage && chapter.next) {
			// Usuário está na última página e existe próximo capítulo
			return {
				chapter,
				goToNext: true,
				nextChapterId: chapter.next,
				isLastPage: true,
			};
		}

		// Alternativa: usar a lista de capítulos ordenada
		if (isLastPage && this.sortedChapters.length > 0) {
			const currentIndex = this.sortedChapters.findIndex(
				(c) => c.id === this.lastReadChapterId,
			);
			if (
				currentIndex >= 0 &&
				currentIndex < this.sortedChapters.length - 1
			) {
				return {
					chapter,
					goToNext: true,
					nextChapterId: this.sortedChapters[currentIndex + 1].id,
					isLastPage: true,
				};
			}
		}

		return { chapter, goToNext: false, nextChapterId: null, isLastPage };
	}

	// ==================== DROPDOWN DE OPÇÕES ====================

	toggleOptionsDropdown() {
		this.showOptionsDropdown.update((v) => !v);
		this.closeAdminDropdown();
	}

	closeOptionsDropdown() {
		this.showOptionsDropdown.set(false);
	}

	toggleAdminDropdown() {
		this.showAdminDropdown.update((v) => !v);
		this.closeOptionsDropdown();
	}

	closeAdminDropdown() {
		this.showAdminDropdown.set(false);
	}

	async checkBookDownloaded() {
		const bookId = this.book()?.id;
		if (!bookId) return;
		const hasChapters = await this.downloadService.hasSavedChapters(bookId);
		if (this.book()?.id !== bookId) return;
		this.hasSavedChapters.set(hasChapters);
	}

	async saveOffline() {
		this.closeOptionsDropdown();

		const b = this.book();
		if (!b) return;

		this.modalService.show(
			'Salvar no App',
			`Deseja salvar todos os capítulos do livro "${b.title}" para leitura offline no app? Isso pode demorar dependendo do número de capítulos.`,
			[
				{
					label: 'Cancelar',
					type: 'secondary',
				},
				{
					label: 'Salvar',
					type: 'primary',
					callback: async () => {
						this.modalService.close();
						await this.ongoingWork.track(() =>
							this.startOfflineSaveProcess(),
						);
					},
				},
			],
			'info',
		);
	}

	private async startOfflineSaveProcess() {
		const b = this.book();
		if (!b) return;

		try {
			// Buscar lista de capítulos
			const [download, chapters] = await Promise.all([
				this.downloadService.startBookDownload(b.id),
				firstValueFrom(this.bookService.getAllChapters(b.id)),
			]);

			if (chapters.length === 0) {
				this.modalService.show(
					'Sem capítulos',
					'Este livro não possui capítulos para salvar.',
					[{ label: 'Ok', type: 'primary' }],
					'info',
				);
				return;
			}

			this.notificationService.info(
				`Salvando ${chapters.length} capítulos para leitura offline. Você pode continuar navegando.`,
				'Salvando no app',
			);

			// Função auxiliar para delay
			const delay = (ms: number) =>
				new Promise<void>((resolve) => setTimeout(resolve, ms));

			// Baixar capítulos sequencialmente em segundo plano com intervalo de 1s
			await this.downloadChaptersInBackground(chapters, delay, download);
		} catch (error) {
			console.error('Erro ao buscar capítulos:', error);
			this.modalService.show(
				'Erro',
				'Não foi possível buscar os capítulos do livro.',
				[{ label: 'Ok', type: 'primary' }],
				'error',
			);
		}
	}

	async downloadFiles() {
		this.closeOptionsDropdown();

		const b = this.book();
		if (!b) return;

		this.modalService.show(
			'Baixar Arquivos',
			`Deseja baixar os capítulos do livro "${b.title}" em formato ZIP (Imagens ou PDF)?`,
			[
				{
					label: 'Cancelar',
					type: 'secondary',
				},
				{
					label: 'Continuar',
					type: 'primary',
					callback: async () => {
						this.modalService.close();
						await this.startDownloadProcess();
					},
				},
			],
			'info',
		);
	}

	private async startDownloadProcess() {
		const b = this.book();
		if (!b) return;

		try {
			// Buscar lista de capítulos
			const chapters = await firstValueFrom(
				this.bookService.getAllChapters(b.id),
			);

			if (chapters.length === 0) {
				this.modalService.show(
					'Sem capítulos',
					'Este livro não possui capítulos para baixar.',
					[{ label: 'Ok', type: 'primary' }],
					'info',
				);
				return;
			}

			// Abrir modal de seleção de formato e capítulos
			this.openDownloadFilesModal(chapters);
		} catch (error) {
			console.error('Erro ao buscar capítulos:', error);
			this.modalService.show(
				'Erro',
				'Não foi possível buscar os capítulos do livro.',
				[{ label: 'Ok', type: 'primary' }],
				'error',
			);
		}
	}

	private openDownloadFilesModal(chapters: Chapterlist[]) {
		const b = this.book();
		if (!b) return;

		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: BookDownloadModalComponent,
			componentData: {
				chapters: chapters.map((ch) => ({
					id: ch.id,
					title: ch.title,
					index: ch.index,
				})),
				bookTitle: b.title,
				close: (result: BookDownloadResult | null) => {
					this.modalService.close();
					if (result) {
						this.processBookDownload(
							result.format,
							result.chapterIds,
							chapters.length,
						);
					}
				},
			},
			useBackdrop: true,
			backdropOpacity: 0.5,
		});
	}

	// Injetar o serviço de download manager
	private downloadManager = inject(DownloadManagerService);

	private processBookDownload(
		format: 'images' | 'pdfs',
		selectedChapterIds: string[],
		totalChapters: number,
	) {
		const b = this.book();
		if (!b) return;

		// Se todos selecionados, envia array vazio (otimização)
		const chapterIds =
			selectedChapterIds.length === totalChapters
				? []
				: selectedChapterIds;

		// Usar o DownloadManagerService para download em background
		// O download continua mesmo se o usuário navegar para outra página
		this.downloadManager.startDownload(b.id, b.title, format, chapterIds);

		this.notificationService.info(
			'Download iniciado em background. Você pode navegar para outras páginas.',
			'Download iniciado',
		);
	}

	async deleteDownloadedBook() {
		this.closeOptionsDropdown();

		const b = this.book();
		if (!b) return;

		this.modalService.show(
			'Excluir Download',
			`Deseja excluir o livro "${b.title}" dos downloads? Os capítulos baixados serão removidos do seu dispositivo.`,
			[
				{
					label: 'Cancelar',
					type: 'primary',
				},
				{
					label: 'Excluir',
					type: 'danger',
					callback: async () => {
						await this.downloadService.deleteBook(b.id);
						await this.checkBookDownloaded();
						this.modalService.close();
						this.notificationService.success(
							'O livro foi removido dos downloads.',
							'Download excluído',
						);
					},
				},
			],
			'warning',
		);
	}

	private async downloadChaptersInBackground(
		chapters: Chapterlist[],
		delay: (ms: number) => Promise<void>,
		download: BookDownload,
	) {
		const b = this.book();
		if (!b) return;

		let downloadedCount = 0;
		let skippedCount = 0;

		// Filtra capítulos que já foram baixados
		const chaptersToDownload: Chapterlist[] = [];
		for (const ch of chapters) {
			const isDownloaded = await this.downloadService.isChapterDownloaded(
				ch.id,
			);
			if (isDownloaded) {
				skippedCount++;
			} else {
				chaptersToDownload.push(ch);
			}
		}

		if (chaptersToDownload.length === 0) {
			await this.checkBookDownloaded();
			this.notificationService.success(
				`Todos os ${skippedCount} capítulos já estavam salvos offline.`,
				'Download concluído',
			);
			return;
		}

		const batchSize = 20;
		for (let i = 0; i < chaptersToDownload.length; i += batchSize) {
			const batch = chaptersToDownload.slice(i, i + batchSize);
			const batchIds = batch.map((ch) => ch.id);

			try {
				// Busca dados de múltiplos capítulos de uma vez (otimizado)
				const fullChapters = await firstValueFrom(
					this.chapterService.getChaptersBatch(batchIds),
				);

				for (const fullChapter of fullChapters) {
					// Baixar capítulo individualmente para salvar no banco local
					try {
						if (await download(b, fullChapter)) downloadedCount++;
					} catch (error) {
						if (error instanceof BookDeletedError) {
							await this.checkBookDownloaded();
							return;
						}
						console.error('Erro ao baixar capítulo:', error);
					}
				}

				// Pequeno delay entre lotes para não sobrecarregar
				if (i + batchSize < chaptersToDownload.length) {
					await delay(500);
				}
			} catch (error) {
				console.error('Erro ao baixar lote de capítulos:', error);
			}
		}

		// Notificar conclusão e atualizar status
		await this.checkBookDownloaded();

		const incompleteCount = chaptersToDownload.length - downloadedCount;
		if (incompleteCount > 0) {
			this.notificationService.warning(
				`${incompleteCount} capítulo(s) de "${b.title}" não foram baixados por inteiro. Salve o livro no app de novo para continuar de onde parou.`,
				'Download incompleto',
			);
			return;
		}
		this.notificationService.success(
			`${downloadedCount} capítulos baixados de "${b.title}"${skippedCount > 0 ? `, ${skippedCount} já estavam salvos` : ''}.`,
			'Download concluído',
		);
	}

	shareBook() {
		this.closeOptionsDropdown();

		const b = this.book();
		if (!b) return;

		if (navigator.share) {
			navigator
				.share({
					title: b.title,
					text: b.description,
					url: window.location.href,
				})
				.catch(console.error);
		} else {
			// Fallback: copia o link
			navigator.clipboard.writeText(window.location.href).then(() => {
				this.notificationService.success(
					'Link copiado para a área de transferência.',
					'Link copiado',
				);
			});
		}
	}

	toggleFavorite() {
		const b = this.book();
		if (!b) return;

		this.interactionService.favorite(b.id).subscribe({
			next: () => {
				this.isFavorited.update((v) => !v);
				this.notificationService.success(
					this.isFavorited()
						? 'Livro adicionado aos favoritos!'
						: 'Livro removido dos favoritos!',
				);
			},
			error: () => {
				this.notificationService.error(
					'Erro ao processar favorito. Você está logado?',
				);
			},
		});
	}

	toggleSubscribe() {
		const b = this.book();
		if (!b) return;

		this.interactionService.subscribe(b.id).subscribe({
			next: () => {
				this.isSubscribed.update((v) => !v);
				this.notificationService.success(
					this.isSubscribed()
						? 'Você se inscreveu para atualizações!'
						: 'Você cancelou sua inscrição.',
				);
			},
			error: () => {
				this.notificationService.error(
					'Erro ao processar inscrição. Você está logado?',
				);
			},
		});
	}

	openAddToCollectionModal() {
		this.closeOptionsDropdown();
		const book = this.book();
		if (!book) return;

		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: AddToCollectionModalComponent,
			componentData: {
				bookId: book.id,
				bookTitle: book.title,
				close: (success: boolean) => {
					this.modalService.close();
					if (success) {
						this.notificationService.success(
							'Livro adicionado à coleção com sucesso!',
						);
					}
				},
			},
			useBackdrop: true,
			backdropOpacity: 0.5,
		});
	}
}
