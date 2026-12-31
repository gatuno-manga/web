import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	Injector,
	inject,
	input,
	linkedSignal,
	signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ChapterCommentsService } from '@features/reading/services/chapter-comments.service';
import { UserService } from '@features/user/services/user.service';
import { ChapterCommentNode } from '@models/book.models';
import { Paginated } from '@models/miscellaneous.models';
import { CommentInitialsPipe } from '@shared/utils/pipes/comment-initials-pipe';
import { formatRelativeTime } from '@shared/utils/relative-time.utils';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { MarkdownComponent, provideMarkdown } from 'ngx-markdown';
import { Observable, of } from 'rxjs';
import { catchError, filter, finalize, map, switchMap } from 'rxjs/operators';
import { CommentEditorComponent } from './comment-editor/comment-editor.component';

type CommentItem = {
	comment: ChapterCommentNode;
	depth: number;
	replyTo: string | null;
	time: string;
	edited: boolean;
	canManage: boolean;
	markdown: string;
};

type Drafts = Record<string, string>;

const DRAFTS_KEY = 'gatuno-comment-drafts';

@Component({
	selector: 'app-chapter-comments',
	standalone: true,
	imports: [
		RouterLink,
		DecimalPipe,
		DatePipe,
		IconsComponent,
		ButtonComponent,
		MarkdownComponent,
		CommentInitialsPipe,
		CommentEditorComponent,
	],
	providers: [provideMarkdown()],
	templateUrl: './chapter-comments.component.html',
	styleUrl: './chapter-comments.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChapterCommentsComponent {
	private chapterCommentsService = inject(ChapterCommentsService);
	private userTokenService = inject(UserTokenService);
	private userService = inject(UserService);
	private notificationService = inject(NotificationService);
	private modalNotificationService = inject(ModalNotificationService);
	private announcer = inject(LiveAnnouncer);
	private injector = inject(Injector);
	private destroyRef = inject(DestroyRef);
	protected router = inject(Router);

	chapterId = input.required<string>();

	commentsLoading = signal<boolean>(false);
	loadError = signal<string | null>(null);
	commentsPage = linkedSignal<string, Paginated<ChapterCommentNode> | null>({
		source: this.chapterId,
		computation: () => null,
	});
	commentsRootPage = linkedSignal({
		source: this.chapterId,
		computation: () => 1,
	});
	commentsRootLimit = signal<number>(10);
	repliesMaxDepth = signal<number>(4);
	showFilters = signal<boolean>(false);

	/** Which editor is open below or in place of a comment: 'reply-<id>' or 'edit-<id>'. */
	activeEditor = linkedSignal<string, string | null>({
		source: this.chapterId,
		computation: () => null,
	});
	composerFocused = linkedSignal({
		source: this.chapterId,
		computation: () => false,
	});
	pending = signal<string | null>(null);
	private failure = signal<{ target: string; message: string } | null>(null);

	userProfile = this.userService.profileSignal;
	userEmail = this.userTokenService.emailSignal;
	admin = this.userTokenService.isAdminSignal;

	// An expired access token is renewed by the interceptor on the next request.
	signedIn = computed(
		() =>
			this.userTokenService.hasValidAccessTokenSignal() ||
			this.userTokenService.hasValidRefreshToken,
	);

	// Kept in the session storage: a send that fails because the session ended
	// leaves this page for the login.
	private drafts = linkedSignal<string, Drafts>({
		source: () =>
			`${DRAFTS_KEY}:${this.userTokenService.userIdSignal() ?? ''}`,
		computation: (key) => this.readDrafts(key),
	});

	composerOpen = computed(
		() => this.composerFocused() || !!this.draftFor('new'),
	);

	comments = computed(() =>
		this.flattenComments(this.commentsPage()?.data ?? []),
	);

	private reloads = signal(0);
	private focusAfterLoad: string[] = [];

	private commentParams = computed(() => ({
		chapterId: this.chapterId(),
		page: this.commentsRootPage(),
		limit: this.commentsRootLimit(),
		maxDepth: this.repliesMaxDepth(),
		reload: this.reloads(),
	}));

	constructor() {
		toObservable(this.commentParams)
			.pipe(
				filter((params) => !!params.chapterId),
				switchMap(({ chapterId, page, limit, maxDepth }) => {
					this.commentsLoading.set(true);
					return this.chapterCommentsService
						.listChapterComments(chapterId, {
							page,
							limit,
							maxDepth,
						})
						.pipe(
							map((response) => ({ response, error: null })),
							catchError((error: unknown) =>
								of({ response: null, error }),
							),
						);
				}),
				takeUntilDestroyed(),
			)
			.subscribe(({ response, error }) => {
				this.commentsLoading.set(false);
				if (!response) {
					this.focusAfterLoad = [];
					this.loadError.set(
						this.failureMessage(
							error,
							'Não foi possível carregar os comentários.',
						),
					);
					return;
				}

				const { page, lastPage } = response.metadata;
				this.loadError.set(null);
				if (page > lastPage) {
					this.commentsRootPage.set(lastPage);
					return;
				}

				this.commentsPage.set(response);
				if (this.focusAfterLoad.length) {
					this.focus(...this.focusAfterLoad, 'comments-title');
					this.focusAfterLoad = [];
				}
			});
	}

	reload(): void {
		this.reloads.update((count) => count + 1);
	}

	draftFor(target: string): string | undefined {
		return this.drafts()[`${this.chapterId()}/${target}`];
	}

	setDraft(target: string, text: string): void {
		this.updateDraft(`${this.chapterId()}/${target}`, text);
	}

	errorFor(target: string): string | null {
		const failure = this.failure();
		return failure?.target === target ? failure.message : null;
	}

	submitComment(): void {
		this.send(
			'new',
			this.draftFor('new'),
			(chapterId, content) =>
				this.chapterCommentsService.createComment(chapterId, content),
			(comment) => {
				this.composerFocused.set(false);
				this.commentsRootPage.set(1);
				this.reloadAndFocus(`comment-${comment.id}`);
				this.announcer.announce('Comentário publicado.');
			},
		);
	}

	submitReply(parentId: string): void {
		const target = `reply-${parentId}`;
		this.send(
			target,
			this.draftFor(target),
			(chapterId, content) =>
				this.chapterCommentsService.createReply(
					chapterId,
					parentId,
					content,
				),
			(reply) => {
				this.closeEditor(target);
				this.reloadAndFocus(
					`comment-${reply.id}`,
					`comment-${parentId}`,
				);
				this.announcer.announce('Resposta enviada.');
				// The list may leave the reply out (depth limit), so the sender
				// needs another sign that it was sent.
				this.notificationService.success('Resposta enviada.');
			},
		);
	}

	saveEdit(comment: ChapterCommentNode): void {
		const target = `edit-${comment.id}`;
		this.send(
			target,
			this.draftFor(target) ?? comment.content,
			(chapterId, content) =>
				this.chapterCommentsService.updateComment(
					chapterId,
					comment.id,
					content,
				),
			() => {
				this.closeEditor(target);
				this.reloadAndFocus(`comment-${comment.id}`);
				this.announcer.announce('Comentário editado.');
			},
		);
	}

	deleteComment(commentId: string): void {
		if (this.pending() || !this.checkAuthAndPrompt()) return;

		this.modalNotificationService.show(
			'Excluir o comentário?',
			'As respostas continuam na conversa.',
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Excluir',
					type: 'danger',
					callback: () => this.confirmDelete(commentId),
				},
			],
			'warning',
		);
	}

	private confirmDelete(commentId: string): void {
		const chapterId = this.chapterId();
		this.pending.set(`delete-${commentId}`);
		this.chapterCommentsService
			.deleteComment(chapterId, commentId)
			.pipe(finalize(() => this.pending.set(null)))
			.subscribe({
				next: () => {
					this.announcer.announce('Comentário excluído.');
					if (chapterId !== this.chapterId()) return;
					this.reloadAndFocus(`comment-${commentId}`);
				},
				error: (error: unknown) => {
					const message = this.failureMessage(
						error,
						'Não foi possível excluir o comentário.',
					);
					this.notificationService.error(message);
					this.announcer.announce(message, 'assertive');
				},
			});
	}

	openEditor(kind: 'reply' | 'edit', commentId: string): void {
		if (!this.checkAuthAndPrompt()) return;
		this.activeEditor.set(`${kind}-${commentId}`);
		this.composerFocused.set(false);
		this.focus(`comment-${kind}-${commentId}`);
	}

	cancelReply(commentId: string): void {
		this.closeEditor(`reply-${commentId}`);
		this.focus(`comment-reply-button-${commentId}`);
	}

	cancelEdit(commentId: string): void {
		this.updateDraft(`${this.chapterId()}/edit-${commentId}`, null);
		this.closeEditor(`edit-${commentId}`);
		this.focus(`comment-edit-button-${commentId}`);
	}

	goToPage(page: number): void {
		const lastPage = this.commentsPage()?.metadata.lastPage ?? 1;
		if (page < 1 || page > lastPage) return;
		this.focusAfterLoad = ['comments-title'];
		this.commentsRootPage.set(page);
	}

	onRootLimitChange(event: Event): void {
		this.commentsRootLimit.set(
			Number((event.target as HTMLSelectElement).value),
		);
		this.commentsRootPage.set(1);
	}

	onRepliesDepthChange(event: Event): void {
		this.repliesMaxDepth.set(
			Number((event.target as HTMLSelectElement).value),
		);
	}

	revealSpoiler(event: Event): void {
		const spoiler = (event.target as Element).closest(
			'.comment-spoiler:not(.is-revealed)',
		);
		if (!spoiler) return;
		// A hidden link must not be followed by the click that reveals it.
		event.preventDefault();
		spoiler.classList.add('is-revealed');
		spoiler.removeAttribute('role');
		spoiler.removeAttribute('aria-label');
		spoiler.setAttribute('tabindex', '-1');
	}

	private send(
		target: string,
		text: string | undefined,
		request: (
			chapterId: string,
			content: string,
		) => Observable<ChapterCommentNode>,
		onSent: (comment: ChapterCommentNode) => void,
	): void {
		if (this.pending() || !this.checkAuthAndPrompt()) return;

		const content = text?.trim();
		if (!content) {
			this.fail(target, 'Escreva algo antes de enviar.');
			return;
		}

		const chapterId = this.chapterId();
		const leftChapter = () =>
			this.destroyRef.destroyed || chapterId !== this.chapterId();

		this.pending.set(target);
		this.failure.set(null);
		request(chapterId, content)
			.pipe(finalize(() => this.pending.set(null)))
			.subscribe({
				next: (comment) => {
					this.updateDraft(`${chapterId}/${target}`, null);
					if (!leftChapter()) onSent(comment);
				},
				error: (error: unknown) => {
					const message = this.failureMessage(
						error,
						'Não foi possível enviar. O texto foi mantido; tente de novo.',
					);
					if (leftChapter()) this.notificationService.error(message);
					else this.fail(target, message);
				},
			});
	}

	private fail(target: string, message: string): void {
		this.failure.set({ target, message });
		this.focus(`comment-${target}`);
	}

	private failureMessage(error: unknown, fallback: string): string {
		switch (error instanceof HttpErrorResponse ? error.status : null) {
			case 0:
				return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
			case 403:
				return 'Sua conta não tem permissão para isso.';
			case 429:
				return 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.';
			default:
				return fallback;
		}
	}

	private closeEditor(target: string): void {
		if (this.activeEditor() === target) this.activeEditor.set(null);
		if (this.failure()?.target === target) this.failure.set(null);
	}

	private reloadAndFocus(...ids: string[]): void {
		this.focusAfterLoad = ids;
		this.reload();
	}

	private focus(...ids: string[]): void {
		afterNextRender(
			() => {
				for (const id of ids) {
					const element = document.getElementById(id);
					if (element) {
						element.focus();
						return;
					}
				}
			},
			{ injector: this.injector },
		);
	}

	private checkAuthAndPrompt(): boolean {
		if (this.signedIn()) return true;

		this.modalNotificationService.show(
			'Entre para comentar',
			'Você precisa de uma conta para participar.',
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Entrar',
					type: 'primary',
					callback: () =>
						this.router.navigate(['/auth/login'], {
							queryParams: { returnUrl: this.router.url },
						}),
				},
			],
			'warning',
		);
		return false;
	}

	private flattenComments(
		nodes: ChapterCommentNode[],
		depth = 0,
		replyTo: string | null = null,
	): CommentItem[] {
		const userId = this.userTokenService.userIdSignal();
		return nodes.flatMap((comment) => [
			{
				comment,
				depth,
				replyTo,
				time: formatRelativeTime(comment.createdAt, undefined, 'long'),
				edited: !comment.isDeleted && this.wasCommentEdited(comment),
				canManage: this.admin() || userId === comment.userId,
				markdown: this.toMarkdown(comment.content),
			},
			...this.flattenComments(
				comment.replies ?? [],
				depth + 1,
				comment.userName,
			),
		]);
	}

	private wasCommentEdited(comment: ChapterCommentNode): boolean {
		const created = new Date(comment.createdAt).getTime();
		const updated = new Date(comment.updatedAt).getTime();
		return updated - created > 1000;
	}

	private toMarkdown(content: string): string {
		return (content || '')
			.replace(/\[spoiler\]([\s\S]+?)\[\/spoiler\]/gi, '||$1||')
			.replace(
				/\|\|([\s\S]+?)\|\|/g,
				'<span class="comment-spoiler" role="button" tabindex="0" aria-label="Mostrar spoiler">$1</span>',
			);
	}

	private updateDraft(key: string, text: string | null): void {
		const { [key]: _, ...others } = this.drafts();
		const drafts = text === null ? others : { ...others, [key]: text };
		this.drafts.set(drafts);
		try {
			sessionStorage.setItem(
				`${DRAFTS_KEY}:${this.userTokenService.userIdSignal() ?? ''}`,
				JSON.stringify(drafts),
			);
		} catch {
			// Without storage the drafts still live as long as this page.
		}
	}

	private readDrafts(key: string): Drafts {
		try {
			return JSON.parse(sessionStorage.getItem(key) ?? '{}');
		} catch {
			return {};
		}
	}
}
