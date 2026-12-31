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
import { BookService } from './book.service';
import { BookMenuService } from './book-menu.service';
import { BookDeletedError, DownloadService } from './download.service';

describe('BookMenuService', () => {
	const book = { id: 'b1', title: 'Lâmina Rubra', description: '' };
	const isAdminSignal = signal(false);
	let downloads: jasmine.SpyObj<DownloadService>;
	let books: jasmine.SpyObj<BookService>;
	let modal: jasmine.SpyObj<ModalNotificationService>;

	beforeEach(() => {
		isAdminSignal.set(false);
		downloads = jasmine.createSpyObj('DownloadService', [
			'isBookDownloaded',
			'hasSavedChapters',
			'deleteBook',
			'isChapterDownloaded',
			'startBookDownload',
		]);
		downloads.isBookDownloaded.and.resolveTo(false);
		downloads.hasSavedChapters.and.resolveTo(false);
		downloads.deleteBook.and.resolveTo();
		books = jasmine.createSpyObj('BookService', [
			'fixAllCovers',
			'getAllChapters',
			'getBook',
		]);
		modal = jasmine.createSpyObj('ModalNotificationService', [
			'show',
			'close',
		]);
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
		modal.show.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === label)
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
		books.fixAllCovers.and.returnValue(of(undefined) as any);

		await choose('Corrigir Capas');
		expect(books.fixAllCovers).not.toHaveBeenCalled();
		confirm('Corrigir');

		expect(books.fixAllCovers).toHaveBeenCalledOnceWith('b1');
	});

	it('holds site updates while a whole book is being saved', async () => {
		const chapters = new Subject<any[]>();
		books.getAllChapters.and.returnValue(chapters);
		const ongoingWork = TestBed.inject(OngoingWorkService);

		await choose('Baixar Livro');
		expect(ongoingWork.isWorking()).toBeFalse();
		const download = confirm('Salvar');
		expect(ongoingWork.isWorking()).toBeTrue();

		chapters.next([]);
		await download;
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('tells how many chapters are incomplete instead of announcing success', async () => {
		const notifications = TestBed.inject(NotificationService);
		const success = spyOn(notifications, 'success');
		const warning = spyOn(notifications, 'warning');
		const chapters = [{ id: 'c1' }, { id: 'c2' }] as any[];
		books.getAllChapters.and.returnValue(of(chapters));
		books.getBook.and.returnValue(of(book as any));
		spyOn(TestBed.inject(ChapterService), 'getChapter').and.callFake((id) =>
			of({ id } as any),
		);
		downloads.isChapterDownloaded.and.callFake(async (id) => id === 'c1');
		downloads.startBookDownload.and.resolveTo(async () => false);

		await choose('Baixar Livro');
		await confirm('Salvar');

		expect(success).not.toHaveBeenCalled();
		expect(warning.calls.mostRecent().args[0]).toContain('1 capítulo(s)');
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
		books.getAllChapters.and.returnValue(of([{ id: 'c1' }] as any[]));
		books.getBook.and.returnValue(of(book as any));
		spyOn(TestBed.inject(ChapterService), 'getChapter').and.callFake(() =>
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
		spyOn(console, 'error');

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
			const firstRun = jasmine.createSpy('firstRun').and.returnValue(
				new Promise((_, reject) => {
					failOldRun = reject;
				}),
			);
			const second = jasmine
				.createSpy('secondRun')
				.and.callFake(secondRun);
			downloads.startBookDownload.and.returnValues(
				Promise.resolve(firstRun),
				Promise.resolve(second),
			);
			downloads.isChapterDownloaded.and.resolveTo(false);
			downloads.isBookDownloaded.and.resolveTo(true);
			books.getAllChapters.and.returnValue(of([{ id: 'c1' }] as any[]));
			books.getBook.and.returnValue(of(book as any));
			spyOn(TestBed.inject(ChapterService), 'getChapter').and.returnValue(
				of({ id: 'c1' } as any),
			);
			const called = async (run: jasmine.Spy) => {
				while (!run.calls.any()) {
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
			expect(menu.isDownloaded()).toBeTrue();
			expect(menu.isDownloadingBook()).toBeFalse();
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
			expect(menu.isDownloadingBook()).toBeTrue();
			finish(true);
			await newRun;
			expect(menu.isDownloadingBook()).toBeFalse();
		});

		it('keeps the progress of the one still running when a later one cannot start', async () => {
			let finish!: (complete: boolean) => void;
			const { newRun } = await startAgain(
				() =>
					new Promise((resolve) => {
						finish = resolve;
					}),
			);
			spyOn(console, 'error');
			downloads.startBookDownload.and.rejectWith(new Error('falhou'));

			await choose('Baixar Livro');
			await confirm('Salvar');

			expect(
				TestBed.inject(BookMenuService).isDownloadingBook(),
			).toBeTrue();
			await endOldRun();
			finish(true);
			await newRun;
		});
	});

	it('stops without a warning when the book is deleted during the download', async () => {
		const notifications = TestBed.inject(NotificationService);
		const success = spyOn(notifications, 'success');
		const warning = spyOn(notifications, 'warning');
		books.getAllChapters.and.returnValue(
			of([{ id: 'c1' }, { id: 'c2' }] as any[]),
		);
		books.getBook.and.returnValue(of(book as any));
		spyOn(TestBed.inject(ChapterService), 'getChapter').and.callFake((id) =>
			of({ id } as any),
		);
		downloads.isChapterDownloaded.and.resolveTo(false);
		const download = jasmine
			.createSpy('download')
			.and.rejectWith(new BookDeletedError());
		downloads.startBookDownload.and.resolveTo(download);
		const menu = TestBed.inject(BookMenuService);

		await choose('Baixar Livro');
		await confirm('Salvar');

		expect(download).toHaveBeenCalledTimes(1);
		expect(menu.isDownloadingBook()).toBeFalse();
		expect(success).not.toHaveBeenCalled();
		expect(warning).not.toHaveBeenCalled();
	});

	it('offers to delete only a book with saved chapters, even if partial, after a confirmation', async () => {
		downloads.hasSavedChapters.and.resolveTo(true);

		await choose('Excluir Download');
		expect(downloads.deleteBook).not.toHaveBeenCalled();
		confirm('Excluir');

		expect(downloads.deleteBook).toHaveBeenCalledOnceWith('b1');
	});
});
