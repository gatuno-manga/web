import { HttpErrorResponse } from '@angular/common/http';
import { PLATFORM_ID, RESPONSE_INIT, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	ActivatedRoute,
	convertToParamMap,
	ParamMap,
	provideRouter,
	Router,
} from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { BookService } from '@features/books/services/book.service';
import {
	BookDeletedError,
	DownloadService,
} from '@features/books/services/download.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { UnifiedReadingProgressService } from '@features/reading/services/unified-reading-progress.service';
import { SettingsService } from '@features/user/services/settings.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { BehaviorSubject, EMPTY, from, of, Subject, throwError } from 'rxjs';
import { BookComponent } from './book.component';

describe('BookComponent', () => {
	let component: BookComponent;
	let fixture: ComponentFixture<BookComponent>;
	let metaService: MetaDataService;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [BookComponent, SharedTestingModule],
			// Without an id in the route, the page goes to the list.
			providers: [provideRouter([{ path: 'books', children: [] }])],
		}).compileComponents();

		fixture = TestBed.createComponent(BookComponent);
		component = fixture.componentInstance;
		metaService = TestBed.inject(MetaDataService);
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should set metadata with dynamic canonical URL and never use example.com', () => {
		const metaSpy = spyOn(metaService, 'setMetaData');
		component.book.set({
			id: 'book-123',
			title: 'Aventura Gatuna',
			description: 'Uma jornada felina',
			cover: 'cover.jpg',
		} as any);

		component.setMetaData();

		expect(metaSpy).toHaveBeenCalled();
		const callArgs = metaSpy.calls.mostRecent().args[0];
		expect(callArgs.title).toBe('Aventura Gatuna');
		expect(callArgs.description).toBe('Uma jornada felina');
		expect(callArgs.url).toContain('/books/book-123');
		expect(callArgs.url).not.toContain('example.com');
	});

	it('should leave no cover URL behind when the reader leaves before the download is read', async () => {
		spyOn(TestBed.inject(BookService), 'getBook').and.returnValue(
			throwError(() => new Error('sem rede')),
		);
		spyOn(TestBed.inject(DownloadService), 'getBook').and.resolveTo({
			id: 'book-123',
			title: 'Aventura',
			cover: new Blob(),
		} as any);
		const created = spyOn(URL, 'createObjectURL').and.callThrough();

		(component as any).loadBook('book-123');
		fixture.destroy();
		await new Promise((resolve) => setTimeout(resolve));

		expect(created).not.toHaveBeenCalled();
	});

	it('should hold site updates while saving the book, since the reader is told to keep browsing', async () => {
		const chapters = new Subject<any[]>();
		spyOn(TestBed.inject(BookService), 'getAllChapters').and.returnValue(
			chapters,
		);
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		const ongoingWork = TestBed.inject(OngoingWorkService);
		component.book.set({ id: 'book-123', title: 'Aventura' } as any);

		await component.saveOffline();
		const saved = showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Salvar')
			?.callback?.();
		expect(ongoingWork.isWorking()).toBeTrue();

		chapters.next([]);
		await saved;
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should not offer to delete what was deleted while the saved chapters were being checked', async () => {
		spyOn(TestBed.inject(BookService), 'getAllChapters').and.returnValue(
			of([{ id: 'c1' }] as any[]),
		);
		const downloads = TestBed.inject(DownloadService);
		spyOn(downloads, 'isChapterDownloaded').and.resolveTo(true);
		spyOn(downloads, 'hasSavedChapters').and.resolveTo(false);
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		component.book.set({ id: 'book-123', title: 'Aventura' } as any);

		await component.saveOffline();
		await showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Salvar')
			?.callback?.();

		expect(component.hasSavedChapters()).toBeFalse();
	});

	it('should not hide the saved chapters of the book opened while another was being deleted', async () => {
		const downloads = TestBed.inject(DownloadService);
		spyOn(downloads, 'hasSavedChapters').and.callFake(
			async (id) => id === 'book-b',
		);
		spyOn(downloads, 'deleteBook').and.callFake(async () => {
			component.book.set({ id: 'book-b' } as any);
			await component.checkBookDownloaded();
		});
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		component.book.set({ id: 'book-a', title: 'Aventura' } as any);

		await component.deleteDownloadedBook();
		await showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Excluir')
			?.callback?.();

		expect(component.hasSavedChapters()).toBeTrue();
	});

	it('should ignore the answer about a book that is no longer open', async () => {
		let answer!: (saved: boolean) => void;
		spyOn(
			TestBed.inject(DownloadService),
			'hasSavedChapters',
		).and.returnValue(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		component.book.set({ id: 'book-a' } as any);
		const check = component.checkBookDownloaded();
		component.book.set({ id: 'book-b' } as any);

		answer(true);
		await check;

		expect(component.hasSavedChapters()).toBeFalse();
	});

	it('should know that the book is saved when it is opened offline', async () => {
		const downloads = TestBed.inject(DownloadService);
		spyOn(TestBed.inject(BookService), 'getBook').and.returnValue(
			throwError(() => new Error('sem rede')),
		);
		spyOn(downloads, 'getBook').and.resolveTo({
			id: 'book-123',
			title: 'Aventura',
			cover: new Blob(),
		} as any);
		spyOn(downloads, 'hasSavedChapters').and.resolveTo(true);

		(component as any).loadBook('book-123');
		await new Promise((resolve) => setTimeout(resolve));

		expect(component.hasSavedChapters()).toBeTrue();
	});

	it('should offer to delete a book with only partial chapters', async () => {
		const downloads = TestBed.inject(DownloadService);
		spyOn(downloads, 'isBookDownloaded').and.resolveTo(false);
		spyOn(downloads, 'hasSavedChapters').and.resolveTo(true);
		component.book.set({ id: 'book-123' } as any);

		await component.checkBookDownloaded();

		expect(component.hasSavedChapters()).toBeTrue();
	});

	it('should not bring back a book deleted while its chapters are being asked for', async () => {
		const downloads = TestBed.inject(DownloadService);
		const db = await (downloads as any).dbPromise;
		await db.put('books', { id: 'book-123' });
		spyOn(downloads as any, 'fetchImageBlob').and.resolveTo(new Blob());
		spyOn(TestBed.inject(BookService), 'getAllChapters').and.returnValue(
			of([{ id: 'c1' }] as any[]),
		);
		spyOn(TestBed.inject(ChapterService), 'getChaptersBatch').and.callFake(
			() =>
				from(
					downloads.deleteBook('book-123').then(() => [
						{
							id: 'c1',
							contentType: 'text',
							content: 'x',
						} as any,
					]),
				),
		);
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		spyOn(console, 'error');
		component.book.set({ id: 'book-123', title: 'Aventura' } as any);

		await component.saveOffline();
		await showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Salvar')
			?.callback?.();
		const book = await downloads.getBook('book-123');
		await downloads.deleteBook('book-123');
		db.close();

		expect(book).toBeUndefined();
	});

	it('should stop without a warning when the book is deleted while being saved', async () => {
		const chapters = [{ id: 'c1' }, { id: 'c2' }] as any[];
		spyOn(TestBed.inject(BookService), 'getAllChapters').and.returnValue(
			of(chapters),
		);
		spyOn(
			TestBed.inject(ChapterService),
			'getChaptersBatch',
		).and.returnValue(of(chapters));
		const downloads = TestBed.inject(DownloadService);
		spyOn(downloads, 'isChapterDownloaded').and.resolveTo(false);
		const download = jasmine
			.createSpy('download')
			.and.rejectWith(new BookDeletedError());
		spyOn(downloads, 'startBookDownload').and.resolveTo(download);
		const warning = spyOn(TestBed.inject(NotificationService), 'warning');
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		component.book.set({ id: 'book-123', title: 'Aventura' } as any);

		await component.saveOffline();
		await showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Salvar')
			?.callback?.();

		expect(download).toHaveBeenCalledTimes(1);
		expect(warning).not.toHaveBeenCalled();
	});

	it('should save the other chapters when one fails, and tell how many are incomplete', async () => {
		const chapters = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] as any[];
		spyOn(TestBed.inject(BookService), 'getAllChapters').and.returnValue(
			of(chapters),
		);
		spyOn(
			TestBed.inject(ChapterService),
			'getChaptersBatch',
		).and.returnValue(of(chapters));
		const downloads = TestBed.inject(DownloadService);
		spyOn(downloads, 'isChapterDownloaded').and.resolveTo(false);
		const download = jasmine
			.createSpy('download')
			.and.returnValues(
				Promise.reject(new Error('sem rede')),
				Promise.resolve(false),
				Promise.resolve(true),
			);
		spyOn(downloads, 'startBookDownload').and.resolveTo(download);
		spyOn(console, 'error');
		const notifications = TestBed.inject(NotificationService);
		const success = spyOn(notifications, 'success');
		const warning = spyOn(notifications, 'warning');
		const showModal = spyOn(
			TestBed.inject(ModalNotificationService),
			'show',
		);
		component.book.set({ id: 'book-123', title: 'Aventura' } as any);

		await component.saveOffline();
		await showModal.calls
			.mostRecent()
			.args[2]?.find((button) => button.label === 'Salvar')
			?.callback?.();

		expect(download).toHaveBeenCalledTimes(3);
		expect(success).not.toHaveBeenCalled();
		expect(warning.calls.mostRecent().args[0]).toContain('2 capítulo(s)');
	});
});

describe('BookComponent reading state', () => {
	let component: BookComponent;
	let fixture: ComponentFixture<BookComponent>;
	let params: BehaviorSubject<ParamMap>;
	let bookService: BookService;
	let progress: Record<string, { chapterId: string; pageIndex: number }>;
	const loggedIn = signal(true);
	const chapters: Record<string, any> = {
		c1: {
			id: 'c1',
			index: 1,
			languageCode: 'pt-BR',
			pages: [{}, {}],
			next: 'c2',
		},
		c2: { id: 'c2', index: 2.5, languageCode: 'pt-BR', pages: [{}, {}] },
	};

	const open = async (id: string) => {
		params.next(convertToParamMap({ id }));
		// The component does not expose when the progress is loaded.
		await new Promise((resolve) => setTimeout(resolve));
	};

	beforeEach(async () => {
		loggedIn.set(true);
		progress = {};
		params = new BehaviorSubject(convertToParamMap({ id: 'new' }));

		await TestBed.configureTestingModule({
			imports: [BookComponent, SharedTestingModule],
			providers: [
				{ provide: ActivatedRoute, useValue: { paramMap: params } },
				{
					provide: UnifiedReadingProgressService,
					useValue: {
						getLastProgressForBook: async (id: string) =>
							progress[id],
					},
				},
				{
					provide: ChapterService,
					useValue: { getChapter: (id: string) => of(chapters[id]) },
				},
				{
					provide: UserTokenService,
					useValue: {
						hasValidAccessTokenSignal: loggedIn,
						isAdminSignal: signal(false),
						userIdSignal: signal('user-1'),
					},
				},
				{
					provide: MqttService,
					useValue: {
						isConnected: () => true,
						watchBook: () => EMPTY,
					},
				},
			],
		})
			.overrideComponent(BookComponent, { set: { template: '' } })
			.compileComponents();

		TestBed.inject(SettingsService).resetSettings();
		bookService = TestBed.inject(BookService);
		spyOn(bookService, 'getBook').and.callFake((id) =>
			of({ id, title: 'Lâmina Rubra' } as any),
		);
		spyOn(bookService, 'getReadStates').and.returnValue(
			of([
				{ languageCode: 'pt-BR', read: true },
				{ languageCode: 'pt-BR', read: false },
				{ languageCode: 'en', read: false },
			]),
		);
		fixture = TestBed.createComponent(BookComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
		await fixture.whenStable();
	});

	it('invites to start a book that was never opened', () => {
		expect(component.readingLabel()).toBe('Começar a ler');
		expect(component.readCount()).toBeNull();
	});

	it('names the chapter that is still being read', async () => {
		progress['b1'] = { chapterId: 'c1', pageIndex: 0 };
		await open('b1');

		expect(component.readingLabel()).toBe('Continuar · Cap. 1');
		expect(component.readCount()).toEqual({ read: 1, total: 2 });
	});

	it('names the next chapter once the last one was finished, as that is what opens', async () => {
		progress['b1'] = { chapterId: 'c1', pageIndex: 1 };
		await open('b1');

		expect(component.readingLabel()).toBe('Continuar · Cap. 2,5');
	});

	it('does not carry the reading state over to another book', async () => {
		progress['b1'] = { chapterId: 'c1', pageIndex: 0 };
		await open('b1');
		await open('b2');

		expect(component.lastReadChapterId).toBeNull();
		expect(component.hasReadPartially()).toBeFalse();
		expect(component.readingLabel()).toBe('Começar a ler');
		expect(component.readCount()).toBeNull();
	});

	it('does not ask for the read chapters of an anonymous reader', async () => {
		loggedIn.set(false);
		progress['b1'] = { chapterId: 'c1', pageIndex: 0 };
		await open('b1');

		expect(component.readingLabel()).toBe('Continuar · Cap. 1');
		expect(bookService.getReadStates).not.toHaveBeenCalled();
	});
});

describe('BookComponent setMetaData publicURL resolution', () => {
	async function setup(publicURL: string, platformId: string) {
		await TestBed.configureTestingModule({
			imports: [BookComponent, SharedTestingModule],
			providers: [
				{ provide: ENVIRONMENT, useValue: { publicURL } },
				{ provide: PLATFORM_ID, useValue: platformId },
			],
		}).compileComponents();

		const fixture = TestBed.createComponent(BookComponent);
		const component = fixture.componentInstance;
		const metaService = TestBed.inject(MetaDataService);
		fixture.detectChanges();
		return { component, metaService };
	}

	it('should use configured publicURL and strip trailing slashes', async () => {
		const { component, metaService } = await setup(
			'https://gatuno.app///',
			'server',
		);
		const metaSpy = spyOn(metaService, 'setMetaData');
		component.book.set({
			id: 'book-123',
			title: 'Aventura Gatuna',
			description: 'Uma jornada felina',
			cover: 'cover.jpg',
		} as any);

		component.setMetaData();

		expect(metaSpy).toHaveBeenCalledWith(
			jasmine.objectContaining({
				url: 'https://gatuno.app/books/book-123',
			}),
		);
	});

	it('should fall back to window.location.origin in browser when publicURL is empty', async () => {
		const { component, metaService } = await setup('', 'browser');
		const metaSpy = spyOn(metaService, 'setMetaData');
		component.book.set({
			id: 'book-123',
			title: 'Aventura Gatuna',
			description: 'Uma jornada felina',
			cover: 'cover.jpg',
		} as any);

		component.setMetaData();

		expect(metaSpy).toHaveBeenCalledWith(
			jasmine.objectContaining({
				url: `${window.location.origin}/books/book-123`,
			}),
		);
	});

	it('should fall back to relative /books/:id path in SSR when publicURL is empty', async () => {
		const { component, metaService } = await setup('   ', 'server');
		const metaSpy = spyOn(metaService, 'setMetaData');
		component.book.set({
			id: 'book-123',
			title: 'Aventura Gatuna',
			description: 'Uma jornada felina',
			cover: 'cover.jpg',
		} as any);

		component.setMetaData();

		expect(metaSpy).toHaveBeenCalledWith(
			jasmine.objectContaining({
				url: '/books/book-123',
			}),
		);
	});
});

describe('BookComponent on the server', () => {
	const openOnServer = async (
		response: ReturnType<BookService['getBook']>,
	) => {
		const responseInit: ResponseInit = {};
		await TestBed.configureTestingModule({
			imports: [BookComponent, SharedTestingModule],
			providers: [
				{ provide: PLATFORM_ID, useValue: 'server' },
				{ provide: RESPONSE_INIT, useValue: responseInit },
				{
					provide: ActivatedRoute,
					useValue: { paramMap: of(convertToParamMap({ id: 'b1' })) },
				},
			],
		}).compileComponents();
		spyOn(TestBed.inject(BookService), 'getBook').and.returnValue(response);
		const navigate = spyOn(TestBed.inject(Router), 'navigate');

		const fixture = TestBed.createComponent(BookComponent);
		fixture.detectChanges();
		return {
			book: fixture.componentInstance.book,
			navigate,
			responseInit,
		};
	};

	it('should leave a restricted book to the browser, which tells the reader why it is not shown', async () => {
		const { book, navigate } = await openOnServer(
			of({ id: 'b1', sensitiveContent: [{ name: 'gore' }] } as any),
		);

		expect(book()).toBeUndefined();
		expect(navigate).not.toHaveBeenCalled();
	});

	const failure = (status: number) =>
		throwError(() => new HttpErrorResponse({ status }));

	it('should answer 404 for a book that does not exist', async () => {
		const { responseInit } = await openOnServer(failure(404));

		expect(responseInit.status).toBe(404);
	});

	it('should not say a book does not exist when the API only failed to answer', async () => {
		for (const status of [0, 403, 500, 503]) {
			TestBed.resetTestingModule();
			const { responseInit } = await openOnServer(failure(status));

			expect(responseInit.status)
				.withContext(`API status ${status}`)
				.toBeUndefined();
		}
	});
});
