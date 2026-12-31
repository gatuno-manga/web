import { HttpErrorResponse } from '@angular/common/http';
import { PLATFORM_ID, RESPONSE_INIT, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	ActivatedRoute,
	convertToParamMap,
	ParamMap,
	Router,
} from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { MqttService } from '@core/services/realtime/mqtt.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { BookService } from '@features/books/services/book.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { UnifiedReadingProgressService } from '@features/reading/services/unified-reading-progress.service';
import { SettingsService } from '@features/user/services/settings.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { BehaviorSubject, EMPTY, of, Subject, throwError } from 'rxjs';
import { BookComponent } from './book.component';

describe('BookComponent', () => {
	let component: BookComponent;
	let fixture: ComponentFixture<BookComponent>;
	let metaService: MetaDataService;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [BookComponent, SharedTestingModule],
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
