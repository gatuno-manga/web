import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { from, of, Subject } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { BookService } from './book.service';
import { BookMenuService } from './book-menu.service';
import { BookDeletedError, DownloadService } from './download.service';

describe('BookMenuService', () => {
	const book = { id: 'b1', title: 'Lâmina Rubra', description: '' };
	const isAdminSignal = signal(false);
	let downloads: MockedObject<DownloadService>;
	let books: MockedObject<BookService>;
	let modal: MockedObject<ModalNotificationService>;

	beforeEach(() => {
		isAdminSignal.set(false);
		downloads = {
			isBookDownloaded: vi
				.fn()
				.mockName('DownloadService.isBookDownloaded'),
			hasSavedChapters: vi
				.fn()
				.mockName('DownloadService.hasSavedChapters'),
			deleteBook: vi.fn().mockName('DownloadService.deleteBook'),
			isChapterDownloaded: vi
				.fn()
				.mockName('DownloadService.isChapterDownloaded'),
			startBookDownload: vi
				.fn()
				.mockName('DownloadService.startBookDownload'),
		} as unknown as MockedObject<DownloadService>;
		downloads.isBookDownloaded.mockResolvedValue(false);
		downloads.hasSavedChapters.mockResolvedValue(false);
		downloads.deleteBook.mockResolvedValue(undefined);
		books = {
			fixAllCovers: vi.fn().mockName('BookService.fixAllCovers'),
			getAllChapters: vi.fn().mockName('BookService.getAllChapters'),
			getBook: vi.fn().mockName('BookService.getBook'),
		} as unknown as MockedObject<BookService>;
		modal = {
			show: vi.fn().mockName('ModalNotificationService.show'),
			close: vi.fn().mockName('ModalNotificationService.close'),
		} as unknown as MockedObject<ModalNotificationService>;
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [
				BookMenuService,
				{ provide: DownloadService, useValue: downloads },
				{ provide: BookService, useValue: books },
				{ provide: ModalNotificationService, useValue: modal },
				{ provide: UserTokenService, useValue: { isAdminSignal } },
			],
		});
	});

	const openMenu = async () => {
		TestBed.inject(BookMenuService).open(
			new MouseEvent('contextmenu'),
			book,
		);
		await Promise.resolve();
		return TestBed.inject(ContextMenuService)
			.state()
			.items.filter((item) => item.type !== 'separator');
	};
	const choose = async (label: string) =>
		(await openMenu()).find((item) => item.label === label)?.action?.();
	const confirm = (label: string) =>
		vi
			.mocked(modal.show)
			.mock.lastCall![2]?.find((button) => button.label === label)
			?.callback?.();

	it('offers a reader only what works for any book', async () => {
		expect((await openMenu()).map((item) => item.label)).toEqual([
			'Abrir em nova aba',
			'Baixar Livro',
			'Compartilhar',
		]);
	});

	it('lets only an admin fix the covers', async () => {
		isAdminSignal.set(true);
		books.fixAllCovers.mockReturnValue(of(undefined) as any);

		await choose('Corrigir Capas');
		expect(books.fixAllCovers).not.toHaveBeenCalled();
		confirm('Corrigir');

		expect(books.fixAllCovers).toHaveBeenCalledTimes(1);

		expect(books.fixAllCovers).toHaveBeenCalledWith('b1');
	});

	it('holds site updates while a whole book is being saved', async () => {
		const chapters = new Subject<any[]>();
		books.getAllChapters.mockReturnValue(chapters);
		const ongoingWork = TestBed.inject(OngoingWorkService);

		await choose('Baixar Livro');
		expect(ongoingWork.isWorking()).toBe(false);
		const download = confirm('Salvar');
		expect(ongoingWork.isWorking()).toBe(true);

		chapters.next([]);
		await download;
		expect(ongoingWork.isWorking()).toBe(false);
	});

	it('tells how many chapters are incomplete instead of announcing success', async () => {
		const notifications = TestBed.inject(NotificationService);
		const success = vi
			.spyOn(notifications, 'success')
			.mockReturnValue(undefined as never);
		const warning = vi
			.spyOn(notifications, 'warning')
			.mockReturnValue(undefined as never);
		const chapters = [{ id: 'c1' }, { id: 'c2' }] as any[];
		books.getAllChapters.mockReturnValue(of(chapters));
		books.getBook.mockReturnValue(of(book as any));
		vi.spyOn(
			TestBed.inject(ChapterService),
			'getChapter',
		).mockImplementation((id) => of({ id } as any));
		downloads.isChapterDownloaded.mockImplementation(
			async (id) => id === 'c1',
		);
		downloads.startBookDownload.mockResolvedValue(async () => false);

		await choose('Baixar Livro');
		await confirm('Salvar');

		expect(success).not.toHaveBeenCalled();
		expect(vi.mocked(warning).mock.lastCall![0]).toContain('1 capítulo(s)');
	});

	it('does not bring back a book deleted while a chapter is being asked for', async () => {
		const real = TestBed.runInInjectionContext(
			() =>
				new DownloadService(
					{ get: () => of(new Blob()) } as any,
					'browser' as any,
				),
		);
		const db = await (real as any).dbPromise;
		await db.put('books', { id: 'b1' });
		books.getAllChapters.mockReturnValue(of([{ id: 'c1' }] as any[]));
		books.getBook.mockReturnValue(of(book as any));
		vi.spyOn(
			TestBed.inject(ChapterService),
			'getChapter',
		).mockImplementation(() =>
			from(
				real.deleteBook('b1').then(
					() =>
						({
							id: 'c1',
							contentType: 'text',
							content: 'x',
						}) as any,
				),
			),
		);
		vi.spyOn(console, 'error').mockReturnValue(undefined);

		await choose('Baixar Livro');
		(TestBed.inject(BookMenuService) as any).downloadService = real;
		await confirm('Salvar');
		const left = await real.getBook('b1');
		await real.deleteBook('b1');
		db.close();

		expect(left).toBeUndefined();
	});

	describe('when an old download ends after the book is downloaded again', () => {
		let endOldRun: () => Promise<void>;
		const startAgain = async (secondRun: () => Promise<boolean>) => {
			let failOldRun!: (reason: Error) => void;
			const firstRun = vi
				.fn()
				.mockName('firstRun')
				.mockReturnValue(
					new Promise((_, reject) => {
						failOldRun = reject;
					}),
				);
			const second = vi
				.fn()
				.mockName('secondRun')
				.mockImplementation(secondRun);
			downloads.startBookDownload
				.mockReturnValueOnce(Promise.resolve(firstRun))
				.mockReturnValueOnce(Promise.resolve(second));
			downloads.isChapterDownloaded.mockResolvedValue(false);
			downloads.isBookDownloaded.mockResolvedValue(true);
			books.getAllChapters.mockReturnValue(of([{ id: 'c1' }] as any[]));
			books.getBook.mockReturnValue(of(book as any));
			vi.spyOn(
				TestBed.inject(ChapterService),
				'getChapter',
			).mockReturnValue(of({ id: 'c1' } as any));
			const called = async (run: Mock) => {
				while (!(vi.mocked(run).mock.calls.length > 0)) {
					await new Promise((resolve) => setTimeout(resolve));
				}
			};

			await choose('Baixar Livro');
			const oldRun = confirm('Salvar');
			await called(firstRun);
			await choose('Baixar Livro');
			const newRun = confirm('Salvar');
			await called(second);
			endOldRun = async () => {
				failOldRun(new BookDeletedError());
				await oldRun;
			};
			return { newRun };
		};

		it('keeps the badge of the finished one', async () => {
			const { newRun } = await startAgain(async () => true);
			await newRun;

			await endOldRun();

			const menu = TestBed.inject(BookMenuService);
			expect(menu.isDownloaded()).toBe(true);
			expect(menu.isDownloadingBook()).toBe(false);
		});

		it('keeps the progress of the one still running', async () => {
			let finish!: (complete: boolean) => void;
			const { newRun } = await startAgain(
				() =>
					new Promise((resolve) => {
						finish = resolve;
					}),
			);

			await endOldRun();

			const menu = TestBed.inject(BookMenuService);
			expect(menu.isDownloadingBook()).toBe(true);
			finish(true);
			await newRun;
			expect(menu.isDownloadingBook()).toBe(false);
		});

		it('keeps the progress of the one still running when a later one cannot start', async () => {
			let finish!: (complete: boolean) => void;
			const { newRun } = await startAgain(
				() =>
					new Promise((resolve) => {
						finish = resolve;
					}),
			);
			vi.spyOn(console, 'error').mockReturnValue(undefined);
			downloads.startBookDownload.mockRejectedValue(new Error('falhou'));

			await choose('Baixar Livro');
			await confirm('Salvar');

			expect(TestBed.inject(BookMenuService).isDownloadingBook()).toBe(
				true,
			);
			await endOldRun();
			finish(true);
			await newRun;
		});
	});

	it('stops without a warning when the book is deleted during the download', async () => {
		const notifications = TestBed.inject(NotificationService);
		const success = vi
			.spyOn(notifications, 'success')
			.mockReturnValue(undefined as never);
		const warning = vi
			.spyOn(notifications, 'warning')
			.mockReturnValue(undefined as never);
		books.getAllChapters.mockReturnValue(
			of([{ id: 'c1' }, { id: 'c2' }] as any[]),
		);
		books.getBook.mockReturnValue(of(book as any));
		vi.spyOn(
			TestBed.inject(ChapterService),
			'getChapter',
		).mockImplementation((id) => of({ id } as any));
		downloads.isChapterDownloaded.mockResolvedValue(false);
		const download = vi
			.fn()
			.mockName('download')
			.mockRejectedValue(new BookDeletedError());
		downloads.startBookDownload.mockResolvedValue(download);
		const menu = TestBed.inject(BookMenuService);

		await choose('Baixar Livro');
		await confirm('Salvar');

		expect(download).toHaveBeenCalledTimes(1);
		expect(menu.isDownloadingBook()).toBe(false);
		expect(success).not.toHaveBeenCalled();
		expect(warning).not.toHaveBeenCalled();
	});

	it('offers to delete only a book with saved chapters, even if partial, after a confirmation', async () => {
		downloads.hasSavedChapters.mockResolvedValue(true);

		await choose('Excluir Download');
		expect(downloads.deleteBook).not.toHaveBeenCalled();
		confirm('Excluir');

		expect(downloads.deleteBook).toHaveBeenCalledTimes(1);

		expect(downloads.deleteBook).toHaveBeenCalledWith('b1');
	});
});
