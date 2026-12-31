import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ChapterCommentsService } from '@features/reading/services/chapter-comments.service';
import { UserService } from '@features/user/services/user.service';
import { ChapterCommentNode } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { NEVER, of, Subject, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { ChapterCommentsComponent } from './chapter-comments.component';

const node = (
	id: string,
	overrides: Partial<ChapterCommentNode> = {},
): ChapterCommentNode => ({
	id,
	chapterId: 'c1',
	userId: 'other',
	userName: 'Marina R.',
	profileImageUrl: '',
	parentId: null,
	content: `Texto ${id}`,
	isPublic: true,
	isDeleted: false,
	createdAt: '2026-01-01T10:00:00.000Z',
	updatedAt: '2026-01-01T10:00:00.000Z',
	replies: [],
	...overrides,
});

const httpError = (status: number) =>
	throwError(() => new HttpErrorResponse({ status }));

describe('ChapterCommentsComponent', () => {
	let fixture: ComponentFixture<ChapterCommentsComponent>;
	let element: HTMLElement;
	let api: MockedObject<ChapterCommentsService>;
	let modal: MockedObject<ModalNotificationService>;
	let toasts: MockedObject<NotificationService>;
	let roots: ChapterCommentNode[];
	let lastPage: number;
	const userId = signal<string | null>('me');
	const admin = signal(false);

	const settle = async () => {
		fixture.detectChanges();
		await fixture.whenStable();
		await new Promise((resolve) => setTimeout(resolve));
		fixture.detectChanges();
	};
	const query = <T extends HTMLElement>(selector: string) =>
		element.querySelector<T>(selector);
	const button = (scope: string, name: string) =>
		Array.from(
			element.querySelectorAll<HTMLButtonElement>(`${scope} button`),
		).find((item) => item.textContent?.trim() === name);
	const click = async (scope: string, name: string) => {
		const target = button(scope, name);
		if (!target) throw new Error(`No button "${name}" in ${scope}`);
		target.click();
		await settle();
	};
	const confirmDelete = async () => {
		const buttons = vi.mocked(modal.show).mock.lastCall![2];
		buttons?.find(({ label }) => label === 'Excluir')?.callback?.();
		await settle();
	};
	const submit = async (scope: string) => {
		const buttons = element.querySelectorAll<HTMLButtonElement>(
			`${scope} app-comment-editor .actions button`,
		);
		buttons[buttons.length - 1].click();
		await settle();
	};
	const write = async (id: string, text: string) => {
		const field = query<HTMLTextAreaElement>(`#${id}`);
		if (!field) throw new Error(`No field ${id}`);
		field.focus();
		field.value = text;
		field.dispatchEvent(new Event('input'));
		await settle();
	};
	const value = (id: string) =>
		query<HTMLTextAreaElement>(`#${id}`)?.value ?? null;
	const create = async () => {
		fixture = TestBed.createComponent(ChapterCommentsComponent);
		fixture.componentRef.setInput('chapterId', 'c1');
		element = fixture.nativeElement;
		document.body.append(element);
		await settle();
	};

	beforeEach(async () => {
		sessionStorage.clear();
		userId.set('me');
		admin.set(false);
		lastPage = 1;
		roots = [
			node('mine', { userId: 'me', userName: 'luna' }),
			node('root', {
				replies: [node('reply', { userName: 'João P.' })],
			}),
			node('gone', { isDeleted: true, content: '[comentario removido]' }),
		];
		api = {
			listChapterComments: vi
				.fn()
				.mockName('ChapterCommentsService.listChapterComments'),
			createComment: vi
				.fn()
				.mockName('ChapterCommentsService.createComment'),
			createReply: vi.fn().mockName('ChapterCommentsService.createReply'),
			updateComment: vi
				.fn()
				.mockName('ChapterCommentsService.updateComment'),
			deleteComment: vi
				.fn()
				.mockName('ChapterCommentsService.deleteComment'),
		} as unknown as MockedObject<ChapterCommentsService>;
		api.listChapterComments.mockImplementation((_chapter, { page }) =>
			of({
				data: roots,
				metadata: { total: roots.length, page, lastPage },
			}),
		);
		modal = {
			show: vi.fn().mockName('ModalNotificationService.show'),
		} as unknown as MockedObject<ModalNotificationService>;
		toasts = {
			success: vi.fn().mockName('NotificationService.success'),
			error: vi.fn().mockName('NotificationService.error'),
		} as unknown as MockedObject<NotificationService>;

		await TestBed.configureTestingModule({
			imports: [ChapterCommentsComponent, SharedTestingModule],
			providers: [
				provideRouter([]),
				{ provide: ChapterCommentsService, useValue: api },
				{ provide: ModalNotificationService, useValue: modal },
				{ provide: NotificationService, useValue: toasts },
				{
					provide: UserService,
					useValue: { profileSignal: signal(null) },
				},
				{
					provide: UserTokenService,
					useValue: {
						hasValidAccessTokenSignal: () => !!userId(),
						hasValidRefreshToken: false,
						userIdSignal: userId,
						emailSignal: signal('luna@example.com'),
						isAdminSignal: admin,
					},
				},
			],
		}).compileComponents();
		await create();
	});

	afterEach(() => {
		fixture.destroy();
		element.remove();
	});

	describe('list', () => {
		it('should nest replies and say whom they answer', () => {
			const reply = query('#comment-reply');

			expect(reply?.style.getPropertyValue('--depth')).toBe('1');
			expect(reply?.getAttribute('aria-label')).toBe(
				'Resposta de João P. a Marina R.',
			);
		});

		it('should offer edit and delete only on own comments', () => {
			expect(button('#comment-mine', 'Editar')).toBeDefined();
			expect(button('#comment-mine', 'Excluir')).toBeDefined();
			expect(button('#comment-root', 'Editar')).toBeUndefined();
			expect(button('#comment-root', 'Excluir')).toBeUndefined();
		});

		it('should let admins manage every comment', async () => {
			admin.set(true);
			await settle();

			expect(button('#comment-root', 'Excluir')).toBeDefined();
		});

		it('should offer no action on a removed comment, which the API refuses', () => {
			expect(query('#comment-gone')?.textContent).toContain(
				'Comentário removido',
			);
			expect(query('#comment-gone button')).toBeNull();
		});

		it('should strip scripts from the comments of other users', async () => {
			roots = [
				node('bad', {
					content:
						'**oi** <img src="data:," onerror="alert(1)"><script>alert(1)</script> [x](javascript:alert(1)) ||<b onclick="alert(1)">y</b>||',
				}),
			];
			fixture.componentInstance.reload();
			await settle();

			const text = query('#comment-bad .text');
			expect(text?.querySelector('strong')?.textContent).toBe('oi');
			expect(
				text?.querySelector('script, [onerror], [onclick]'),
			).toBeNull();
			expect(
				text?.querySelector('a')?.getAttribute('href') ?? '',
			).not.toMatch(/^javascript:/);
		});

		it('should hide spoilers until they are activated', async () => {
			roots = [node('spoiler', { content: 'Foi o ||mordomo||' })];
			fixture.componentInstance.reload();
			await settle();
			const spoiler = query('.comment-spoiler');
			expect(spoiler?.getAttribute('aria-label')).toBe('Mostrar spoiler');

			spoiler?.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
			);

			expect(spoiler?.classList).toContain('is-revealed');
			expect(spoiler?.hasAttribute('aria-label')).toBe(false);
		});

		it('should offer a retry when loading fails, and recover', async () => {
			api.listChapterComments.mockReturnValue(httpError(500));
			fixture.componentInstance.reload();
			await settle();
			expect(query('.state')?.textContent).toContain(
				'Não foi possível carregar',
			);

			api.listChapterComments.mockReturnValue(
				of({
					data: [node('back')],
					metadata: { total: 1, page: 1, lastPage: 1 },
				}),
			);
			await click('.state', 'Tentar novamente');

			expect(query('.state')).toBeNull();
			expect(query('#comment-back')).not.toBeNull();
		});

		it('should load the next page and move the focus to the heading', async () => {
			lastPage = 2;
			fixture.componentInstance.reload();
			await settle();

			await click('.pagination', 'Próxima');

			expect(
				vi.mocked(api.listChapterComments).mock.lastCall![1].page,
			).toBe(2);
			expect(document.activeElement?.id).toBe('comments-title');
		});

		it('should start at the first page of another chapter', async () => {
			lastPage = 3;
			fixture.componentInstance.reload();
			await settle();
			await click('.pagination', 'Próxima');

			fixture.componentRef.setInput('chapterId', 'c2');
			await settle();

			const [chapter, options] = vi.mocked(api.listChapterComments).mock
				.lastCall!;
			expect(chapter).toBe('c2');
			expect(options.page).toBe(1);
		});
	});

	describe('writing', () => {
		it('should publish once, clear the field and focus the new comment', async () => {
			const response = new Subject<ChapterCommentNode>();
			api.createComment.mockReturnValue(response);
			await write('comment-new', '  Olá  ');

			await submit('.composer');
			fixture.componentInstance.submitComment();
			expect(api.createComment).toHaveBeenCalledTimes(1);
			expect(api.createComment).toHaveBeenCalledWith('c1', 'Olá');

			roots = [node('fresh', { userId: 'me' }), ...roots];
			response.next(roots[0]);
			response.complete();
			await settle();

			expect(value('comment-new')).toBe('');
			expect(document.activeElement?.id).toBe('comment-fresh');
		});

		it('should keep the text and explain when publishing fails', async () => {
			api.createComment.mockReturnValue(httpError(429));
			await write('comment-new', 'Meu texto');

			await submit('.composer');

			expect(value('comment-new')).toBe('Meu texto');
			expect(query('.composer [role="alert"]')?.textContent).toContain(
				'Aguarde um minuto',
			);
			expect(document.activeElement?.id).toBe('comment-new');
			expect(button('.composer', 'Publicar')?.disabled).toBe(false);
		});

		it('should restore the draft after the page is left and opened again', async () => {
			await write('comment-new', 'Rascunho');
			fixture.destroy();
			element.remove();

			await create();

			expect(value('comment-new')).toBe('Rascunho');
		});

		it('should keep each draft in its chapter and with its user', async () => {
			await write('comment-new', 'Sobre o capítulo 1');

			fixture.componentRef.setInput('chapterId', 'c2');
			await settle();
			expect(value('comment-new')).toBe('');

			fixture.componentRef.setInput('chapterId', 'c1');
			await settle();
			expect(value('comment-new')).toBe('Sobre o capítulo 1');

			userId.set('someone-else');
			await settle();
			expect(value('comment-new')).toBe('');
		});

		it('should not send an empty comment', async () => {
			await write('comment-new', '   ');

			await submit('.composer');

			expect(api.createComment).not.toHaveBeenCalled();
			expect(query('.composer [role="alert"]')).not.toBeNull();
		});

		it('should format the selected text without replacing it', async () => {
			await write('comment-new', 'um dois');
			query<HTMLTextAreaElement>('#comment-new')?.setSelectionRange(3, 7);

			await click('.composer .toolbar', 'Spoiler');

			expect(value('comment-new')).toBe('um ||dois||');
		});
	});

	describe('replying', () => {
		beforeEach(() => click('#comment-root', 'Responder'));

		it('should focus the reply field and give the focus back on cancel', async () => {
			expect(document.activeElement?.id).toBe('comment-reply-root');

			await click('#comment-root', 'Cancelar');

			expect(document.activeElement?.id).toBe(
				'comment-reply-button-root',
			);
		});

		it('should keep the reply draft after cancelling', async () => {
			await write('comment-reply-root', 'Concordo');
			await click('#comment-root', 'Cancelar');
			await click('#comment-root', 'Responder');

			expect(value('comment-reply-root')).toBe('Concordo');
		});

		it('should confirm the reply even when the list does not bring it', async () => {
			api.createReply.mockReturnValue(of(node('hidden')));
			await write('comment-reply-root', 'Concordo');

			await submit('#comment-root');

			expect(api.createReply).toHaveBeenCalledTimes(1);

			expect(api.createReply).toHaveBeenCalledWith(
				'c1',
				'root',
				'Concordo',
			);
			expect(toasts.success).toHaveBeenCalled();
			expect(query('#comment-reply-root')).toBeNull();
			expect(document.activeElement?.id).toBe('comment-root');
		});
	});

	describe('editing and deleting', () => {
		it('should save the edited text and focus the comment', async () => {
			api.updateComment.mockReturnValue(of(node('mine')));
			await click('#comment-mine', 'Editar');
			expect(value('comment-edit-mine')).toBe('Texto mine');
			await write('comment-edit-mine', 'Texto novo');

			await submit('#comment-mine');

			expect(api.updateComment).toHaveBeenCalledTimes(1);

			expect(api.updateComment).toHaveBeenCalledWith(
				'c1',
				'mine',
				'Texto novo',
			);
			expect(document.activeElement?.id).toBe('comment-mine');
		});

		it('should let the whole text be erased while editing', async () => {
			await click('#comment-mine', 'Editar');
			await write('comment-edit-mine', '');

			expect(value('comment-edit-mine')).toBe('');
		});

		it('should drop the changes on cancel', async () => {
			await click('#comment-mine', 'Editar');
			await write('comment-edit-mine', 'Desistir disto');
			await click('#comment-mine', 'Cancelar');
			expect(document.activeElement?.id).toBe('comment-edit-button-mine');

			await click('#comment-mine', 'Editar');

			expect(value('comment-edit-mine')).toBe('Texto mine');
		});

		it('should delete once and focus what is left of the comment', async () => {
			const response = new Subject<{
				message: string;
			}>();
			api.deleteComment.mockReturnValue(response);
			await click('#comment-mine', 'Excluir');
			expect(api.deleteComment).not.toHaveBeenCalled();
			await confirmDelete();
			fixture.componentInstance.deleteComment('mine');
			expect(modal.show).toHaveBeenCalledTimes(1);
			expect(api.deleteComment).toHaveBeenCalledTimes(1);
			expect(api.deleteComment).toHaveBeenCalledWith('c1', 'mine');

			roots[0] = node('mine', { userId: 'me', isDeleted: true });
			response.next({ message: 'ok' });
			response.complete();
			await settle();

			expect(document.activeElement?.id).toBe('comment-mine');
		});

		it('should say so when deleting fails', async () => {
			api.deleteComment.mockReturnValue(httpError(500));

			await click('#comment-mine', 'Excluir');
			await confirmDelete();

			expect(toasts.error).toHaveBeenCalled();
			expect(button('#comment-mine', 'Excluir')?.disabled).toBe(false);
		});
	});

	describe('signed out', () => {
		beforeEach(async () => {
			userId.set(null);
			await settle();
		});

		it('should show the comments and a link to the login', () => {
			expect(query('#comment-root')).not.toBeNull();
			expect(query('#comment-new')).toBeNull();
			expect(query('.sign-in')?.getAttribute('href')).toContain(
				'/auth/login?returnUrl=',
			);
		});

		it('should ask for login instead of opening a reply', async () => {
			await click('#comment-root', 'Responder');

			expect(modal.show).toHaveBeenCalled();
			expect(query('#comment-reply-root')).toBeNull();
		});
	});

	it('should show placeholders while the first page loads', async () => {
		api.listChapterComments.mockReturnValue(NEVER);
		fixture.componentRef.setInput('chapterId', 'c9');
		await settle();

		expect(query('[aria-label="Carregando comentários"]')).not.toBeNull();
		expect(query('article')).toBeNull();
	});
});
