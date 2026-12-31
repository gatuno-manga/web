import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';
import { of, Subject } from 'rxjs';
import { BookService } from './book.service';
import { BookMenuService } from './book-menu.service';
import { DownloadService } from './download.service';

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
			'deleteBook',
			'isChapterDownloaded',
			'downloadChapter',
		]);
		downloads.isBookDownloaded.and.resolveTo(false);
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
		const download = confirm('Baixar');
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
		downloads.downloadChapter.and.resolveTo(false);

		await choose('Baixar Livro');
		await confirm('Baixar');

		expect(success).not.toHaveBeenCalled();
		expect(warning.calls.mostRecent().args[0]).toContain('1 capítulo(s)');
	});

	it('offers to delete only a downloaded book, after a confirmation', async () => {
		downloads.isBookDownloaded.and.resolveTo(true);

		await choose('Excluir Download');
		expect(downloads.deleteBook).not.toHaveBeenCalled();
		confirm('Excluir');

		expect(downloads.deleteBook).toHaveBeenCalledOnceWith('b1');
	});
});
