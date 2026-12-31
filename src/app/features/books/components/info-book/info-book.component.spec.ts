import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
	BehaviorSubject,
	EMPTY,
	firstValueFrom,
	from,
	of,
	Subject,
	throwError,
} from 'rxjs';

import { InfoBookComponent } from './info-book.component';

registerLocaleData(localePt, 'pt-BR');

import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { BookService } from '@features/books/services/book.service';
import {
	BookDeletedError,
	DownloadService,
} from '@features/books/services/download.service';
import { SavedPagesService } from '@features/books/services/saved-pages.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { UserService } from '@features/user/services/user.service';
import { ScrapingStatus } from '@models/book.models';
import { ContextMenuService } from '@ui/organisms/context-menu/context-menu.service';

describe('InfoBookComponent', () => {
	let component: InfoBookComponent;
	let fixture: ComponentFixture<InfoBookComponent>;

	let watchSubject: Subject<any>;
	let mockBookService: any;
	let mockModalService: any;
	let mockContextMenuService: any;
	let mockUserTokenService: {
		isAdminSignal: WritableSignal<boolean>;
		hasValidAccessTokenSignal: WritableSignal<boolean>;
	};
	let mockUserService: any;
	let mockDownloadService: any;
	let mockChapterService: any;
	let mockSavedPagesService: any;
	let mockNotificationService: any;

	beforeEach(async () => {
		watchSubject = new Subject<any>();

		mockBookService = {
			getChapters: jasmine.createSpy('getChapters').and.returnValue(
				of({
					data: [{ id: 'c1', title: 'Chapter 1', index: 1 }],
					nextCursor: null,
					hasNextPage: false,
				}),
			),
			getCovers: jasmine
				.createSpy('getCovers')
				.and.returnValue(of([{ id: 'cv1', url: 'http://img' }])),
			getInfo: jasmine.createSpy('getInfo').and.returnValue(
				of({
					alternativeTitle: [],
					originalUrl: ['https://example.com/test'],
					scrapingStatus: ScrapingStatus.READY,
					createdAt: new Date(),
					updatedAt: new Date(),
				}),
			),
			// return EMPTY to avoid triggering window.location.reload() in the component
			selectCover: jasmine
				.createSpy('selectCover')
				.and.returnValue(EMPTY),
			watchBook: jasmine
				.createSpy('watchBook')
				.and.returnValue(watchSubject.asObservable()),
		};

		mockModalService = {
			show: jasmine.createSpy('show'),
			close: jasmine.createSpy('close'),
		};

		mockContextMenuService = {
			open: jasmine.createSpy('open'),
			state: signal({ isOpen: false, items: [], x: 0, y: 0 }),
		};

		mockUserTokenService = {
			isAdminSignal: signal(false),
			hasValidAccessTokenSignal: signal(false),
		};

		mockUserService = {
			hasPermission: jasmine
				.createSpy('hasPermission')
				.and.returnValue(false),
		};

		mockDownloadService = {
			downloadProgress$: new BehaviorSubject(new Map()),
			bookDeleted$: new Subject<string>(),
			isChapterDownloaded: jasmine
				.createSpy('isChapterDownloaded')
				.and.returnValue(Promise.resolve(false)),
		};

		mockChapterService = {
			markAsRead: jasmine.createSpy('markAsRead').and.returnValue(of({})),
			markAsUnread: jasmine
				.createSpy('markAsUnread')
				.and.returnValue(of({})),
			getChapter: jasmine.createSpy('getChapter').and.returnValue(of({})),
			markManyAsRead: jasmine
				.createSpy('markManyAsRead')
				.and.returnValue(of([])),
			markManyAsUnread: jasmine
				.createSpy('markManyAsUnread')
				.and.returnValue(of([])),
		};

		mockSavedPagesService = {
			getSavedPagesByBook: jasmine
				.createSpy('getSavedPagesByBook')
				.and.returnValue(of([])),
		};

		mockNotificationService = {
			success: jasmine.createSpy('success'),
			error: jasmine.createSpy('error'),
			notify: jasmine.createSpy('notify'),
		};

		await TestBed.configureTestingModule({
			imports: [InfoBookComponent],
			providers: [
				provideRouter([]),
				{ provide: LOCALE_ID, useValue: 'pt-BR' },
				{ provide: BookService, useValue: mockBookService },
				{
					provide: ModalNotificationService,
					useValue: mockModalService,
				},
				{
					provide: ContextMenuService,
					useValue: mockContextMenuService,
				},
				{ provide: UserTokenService, useValue: mockUserTokenService },
				{ provide: UserService, useValue: mockUserService },
				{ provide: DownloadService, useValue: mockDownloadService },
				{ provide: ChapterService, useValue: mockChapterService },
				{ provide: SavedPagesService, useValue: mockSavedPagesService },
				{
					provide: NotificationService,
					useValue: mockNotificationService,
				},
			],
		}).compileComponents();

		fixture = TestBed.createComponent(InfoBookComponent);
		component = fixture.componentInstance;
		// provide an id so ngAfterViewInit can subscribe (watchBook is mocked)
		fixture.componentRef.setInput('id', 'book-1');
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('urlTransform should return hostname', () => {
		const host = component.urlTransform('https://sub.example.com/path?x=1');
		expect(host).toBe('sub.example.com');
	});

	it('loadChapters should set chapters from service', () => {
		component.loadChapters();
		expect(mockBookService.getChapters).toHaveBeenCalledWith('book-1', {
			cursor: undefined,
			limit: 200,
			order: 'ASC',
			languageCode: undefined,
		});
		expect(component.chapters().length).toBeGreaterThan(0);
		expect(component.chapters()[0].title).toBe('Chapter 1');
	});

	it('should mark only complete chapters as downloaded when offline, so that a partial one can be resumed', async () => {
		mockDownloadService.getChaptersByBook = async () => [
			{ id: 'whole', index: 1, status: 'completed' },
			{ id: 'legacy', index: 2 },
			{ id: 'partial', index: 3, status: 'partial' },
		];
		mockBookService.getChapters.and.returnValue(
			throwError(() => new Error('sem rede')),
		);
		spyOn(console, 'error');

		component.loadChapters();
		await new Promise((resolve) => setTimeout(resolve));

		expect(component.chapters().length).toBe(3);
		expect([...component.chaptersDownloadStatus()]).toEqual([
			['whole', 'downloaded'],
			['legacy', 'downloaded'],
		]);

		fixture.detectChanges();
		await fixture.whenStable();
		fixture.detectChanges();
		const rows: Element[] = [
			...fixture.nativeElement.querySelectorAll('.chapter'),
		];
		expect(
			rows
				.filter((row) => row.querySelector('.icon-downloaded'))
				.map((row) =>
					row.querySelector('.chapter-name')?.textContent?.trim(),
				)
				.sort(),
		).toEqual(['Capítulo 1', 'Capítulo 2']);
	});

	it('loadCovers should set covers from service', () => {
		component.loadCovers();
		expect(mockBookService.getCovers).toHaveBeenCalledWith('book-1');
		expect(component.covers().length).toBeGreaterThan(0);
		expect(component.covers()[0].id).toBe('cv1');
	});

	it('shows each art above its placeholder', async () => {
		const image =
			'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
		mockBookService.getCovers.and.returnValue(
			of([{ id: 'cv1', url: image }]),
		);
		// The component picks its first tab after the first render.
		await fixture.whenStable();
		component.selectTab(component.tab.covers);
		fixture.detectChanges();
		await fixture.whenStable();
		fixture.detectChanges();

		const tab: HTMLElement = fixture.nativeElement.querySelector('#covers');
		const cover = tab.querySelector('.cover') as HTMLElement;
		const img = cover.querySelector('img') as HTMLElement;
		tab.style.transition = 'none';
		cover.style.contentVisibility = 'visible';
		// Images ignore the pointer, which would hide them from the lookup.
		img.style.pointerEvents = 'auto';
		img.scrollIntoView({ block: 'center' });
		const { x, y, width, height } = img.getBoundingClientRect();

		const topToBottom = document
			.elementsFromPoint(x + width / 2, y + height / 2)
			.filter((el) => el === img || el.matches('.cover-placeholder'));

		expect(topToBottom).toEqual([
			img,
			cover.querySelector('.cover-placeholder') as HTMLElement,
		]);
	});

	it('loadExtraInfo should set extraInfo from service', () => {
		component.loadExtraInfo();
		expect(mockBookService.getInfo).toHaveBeenCalledWith('book-1');
		expect(component.extraInfo().originalUrl?.[0]).toContain('example.com');
	});

	it('selectTab triggers module load function when not loaded', async () => {
		const index = component.tab.covers;
		// replace function with spy that resolves
		component.modulesLoad[index].function = jasmine
			.createSpy('fn')
			.and.returnValue(Promise.resolve());

		// ensure not loaded
		component.modulesLoad[index].load.set(false);
		component.selectTab(index);

		expect(component.selectedTab()).toBe(index);
		expect(component.modulesLoad[index].function).toHaveBeenCalled();
		expect(component.modulesLoad[index].load()).toBeTrue();
	});

	it('selectCover should show modal and call selectCover', (done) => {
		// make modal.show call the confirmation callback immediately
		mockModalService.show.and.callFake(
			(_title: string, _msg: string, buttons: any[]) => {
				// call the 'Sim' button callback (assumed to be second)
				if (buttons?.[1] && typeof buttons[1].callback === 'function') {
					buttons[1].callback();
				}
			},
		);

		const cover = { id: 'cv1', url: 'http://img' } as any;
		component.selectCover(cover);

		// selectCover should call modal.show
		expect(mockModalService.show).toHaveBeenCalled();
		// and then bookService.selectCover should have been called
		setTimeout(() => {
			expect(mockBookService.selectCover).toHaveBeenCalledWith(
				'book-1',
				'cv1',
			);
			done();
		}, 0);
	});

	it('websocket events should trigger loads when appropriate', () => {
		// spy on loadChapters
		spyOn(component, 'loadChapters').and.callThrough();

		// ensure selected tab and module load flag
		component.selectedTab.set(component.tab.chapters);
		component.modulesLoad[component.tab.chapters].load.set(true);

		// emit an event via the subject
		watchSubject.next({ type: 'chapters.updated' });

		expect(component.loadChapters).toHaveBeenCalled();
	});

	it('should reload chapters when toggling sort order', () => {
		spyOn(component, 'loadChapters').and.callThrough();

		component.toggleSort(); // Should switch to Descending (false) and call loadChapters

		expect(component.sortAscending()).toBeFalse();
		expect(component.loadChapters).toHaveBeenCalled();
		expect(mockBookService.getChapters).toHaveBeenCalledWith('book-1', {
			cursor: undefined,
			limit: 200,
			order: 'DESC',
			languageCode: undefined,
		});
	});

	it('should sort chapters by languageCode when index is the same', () => {
		component.chapters.set([
			{ id: '1', index: 1, languageCode: 'pt-br' } as any,
			{ id: '2', index: 1, languageCode: 'en' } as any,
			{ id: '3', index: 1, languageCode: 'es' } as any,
			{ id: '4', index: 2, languageCode: 'en' } as any,
		]);
		component.sortAscending.set(true);

		component.sortChapters();

		const chapters = component.chapters();
		expect(chapters[0].id).toBe('2'); // en
		expect(chapters[1].id).toBe('3'); // es
		expect(chapters[2].id).toBe('1'); // pt-br
		expect(chapters[3].id).toBe('4'); // index 2
	});

	it('loadMoreChapters should request next page when cursor exists', () => {
		const loadChaptersPageSpy = spyOn<any>(component, 'loadChaptersPage');
		component.nextChaptersCursor.set('cursor-123');
		component.hasMoreChapters.set(true);

		component.loadMoreChapters();

		expect(loadChaptersPageSpy).toHaveBeenCalledWith('cursor-123', true);
	});

	it('onWindowScroll should request more chapters when near bottom', () => {
		spyOn(component, 'loadMoreChapters');
		component.selectedTab.set(component.tab.chapters);
		component.hasMoreChapters.set(true);
		component.isLoadingMoreChapters.set(false);

		const tabs =
			component.containerElement.nativeElement.querySelectorAll(
				'.container',
			);
		const activeTab = tabs[component.tab.chapters] as HTMLElement;
		spyOn(activeTab, 'getBoundingClientRect').and.returnValue({
			bottom: window.innerHeight + 500,
		} as DOMRect);

		component.onWindowScroll();

		expect(component.loadMoreChapters).toHaveBeenCalled();
	});

	it('onWindowScroll should not request more chapters while loading', () => {
		spyOn(component, 'loadMoreChapters');
		component.selectedTab.set(component.tab.chapters);
		component.hasMoreChapters.set(true);
		component.isLoadingMoreChapters.set(true);

		component.onWindowScroll();

		expect(component.loadMoreChapters).not.toHaveBeenCalled();
	});

	it('onCoverContextMenu should show Copy and Download Image for non-admin', () => {
		const event = new MouseEvent('contextmenu');
		const cover = { id: 'cv1', url: 'http://img' } as any;

		component.onCoverContextMenu(event, cover);

		expect(mockContextMenuService.open).toHaveBeenCalled();
		const args = mockContextMenuService.open.calls.mostRecent().args;
		expect(args[0]).toBe(event);
		// Non-admin sees 2 items: Copy Image and Download Image
		expect(args[1].length).toBe(2);
		expect(args[1][0].label).toBe('Copiar Imagem');
		expect(args[1][1].label).toBe('Baixar Imagem');
	});

	it('onCoverContextMenu should show Select Cover, Edit, Correct and Remove options for admin', () => {
		mockUserTokenService.isAdminSignal.set(true);
		mockUserService.hasPermission.and.callFake(
			(perm: string) => perm === 'internal:books:edit',
		);
		const event = new MouseEvent('contextmenu');
		const cover = { id: 'cv1', url: 'http://img' } as any;

		component.onCoverContextMenu(event, cover);

		const args = mockContextMenuService.open.calls.mostRecent().args;
		// Admin sees 9 items: Copy Image, Download Image, Separator, Select, Edit, Separator, Correct, Separator, Remove
		expect(args[1].length).toBe(9);
		expect(args[1][0].label).toBe('Copiar Imagem');
		expect(args[1][1].label).toBe('Baixar Imagem');
		expect(args[1][2].type).toBe('separator');
		expect(args[1][3].label).toBe('Selecionar como Capa Principal');
		expect(args[1][4].label).toBe('Editar');
		expect(args[1][5].type).toBe('separator');
		expect(args[1][6].label).toBe('Corrigir Capa');
		expect(args[1][7].type).toBe('separator');
		expect(args[1][8].label).toBe('Apagar');
	});

	it('should treat Chapterlist.read: null as unread/falsy in context menu', () => {
		const unreadChapter = {
			id: 'ch-null',
			index: 1,
			title: 'Null Read Chapter',
			read: null,
		} as any;
		component.chapters.set([unreadChapter]);

		component.onChapterContextMenu(
			new MouseEvent('contextmenu'),
			unreadChapter,
		);
		const items = mockContextMenuService.open.calls.mostRecent().args[1];
		expect(
			items.some((i: any) => i.label === 'Marcar como Lido'),
		).toBeTrue();
		expect(
			items.some((i: any) => i.label === 'Marcar como Não Lido'),
		).toBeFalse();
	});

	it('should hold site updates between the chapters of a selection', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		const first = new Subject<void>();
		spyOn(component, 'downloadChapter').and.returnValue(
			firstValueFrom(first),
		);
		mockDownloadService.startBookDownload = async () => async () => true;
		component.chapters.set([{ id: 'c1' } as any]);
		component.selectedChapters.set(new Set(['c1']));

		const downloads = component.downloadSelectedChapters();
		expect(ongoingWork.isWorking()).toBeTrue();
		first.next();
		await Promise.resolve();
		expect(ongoingWork.isWorking()).toBeTrue();

		await downloads;
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should hold site updates while an image is being downloaded', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		spyOn(HTMLAnchorElement.prototype, 'click');
		spyOn(window, 'fetch').and.resolveTo(new Response('image'));

		const download = component.downloadImage('/cover.webp', 'capa');
		expect(ongoingWork.isWorking()).toBeTrue();

		await download;
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should stop a selection when its book is deleted, without bringing it back', async () => {
		const real = TestBed.runInInjectionContext(
			() =>
				new DownloadService(
					{ get: () => of(new Blob()) } as any,
					'browser' as any,
				),
		);
		const db = await (real as any).dbPromise;
		await db.put('books', { id: 'book-1' });
		(component as any).downloadService = real;
		mockBookService.getBook = () => of({ id: 'book-1' });
		mockChapterService.getChapter.and.callFake((id: string) => {
			const chapter = { id, contentType: 'text', content: 'x' };
			return id === 'c1'
				? from(real.deleteBook('book-1').then(() => chapter))
				: of(chapter);
		});
		spyOn(console, 'error');
		fixture.componentRef.setInput('bookBasic', { id: 'book-1' });
		component.chapters.set([{ id: 'c1' }, { id: 'c2' }] as any[]);
		component.selectedChapters.set(new Set(['c1', 'c2']));

		await component.downloadSelectedChapters();
		const left = await real.getBook('book-1');
		await real.deleteBook('book-1');
		db.close();

		expect(left).toBeUndefined();
		expect(mockChapterService.getChapter).not.toHaveBeenCalledWith('c2');
		expect([...component.chaptersDownloadStatus().values()]).not.toContain(
			'pending',
		);
	});

	it('should keep the chapters waiting in a newer selection when an old one stops', async () => {
		let failOldRun!: (reason: Error) => void;
		const runs = [
			() =>
				new Promise((_, reject) => {
					failOldRun = reject;
				}),
			() => new Promise(() => undefined),
		];
		mockDownloadService.startBookDownload = async () => runs.shift();
		mockBookService.getBook = () => of({ id: 'book-1' });
		fixture.componentRef.setInput('bookBasic', { id: 'book-1' });
		component.chapters.set(
			['c1', 'c2', 'c3', 'c4'].map((id) => ({ id })) as any[],
		);
		const settle = () => new Promise((resolve) => setTimeout(resolve));

		component.selectedChapters.set(new Set(['c1', 'c2']));
		const oldSelection = component.downloadSelectedChapters();
		await settle();
		component.selectedChapters.set(new Set(['c3', 'c4']));
		void component.downloadSelectedChapters();
		await settle();
		failOldRun(new BookDeletedError());
		await oldSelection;

		const status = component.chaptersDownloadStatus();
		expect(status.get('c4')).toBe('pending');
		expect(status.has('c2')).toBeFalse();
	});

	it('should let a chapter be selected again when its data cannot be fetched', async () => {
		mockDownloadService.startBookDownload = async () => async () => true;
		mockBookService.getBook = () => of({ id: 'book-1' });
		mockChapterService.getChapter.and.returnValue(
			throwError(() => new Error('sem rede')),
		);
		spyOn(console, 'error');
		fixture.componentRef.setInput('bookBasic', { id: 'book-1' });
		component.chapters.set([{ id: 'c1' }] as any[]);
		component.selectedChapters.set(new Set(['c1']));

		await component.downloadSelectedChapters();

		expect(component.chaptersDownloadStatus().has('c1')).toBeFalse();
	});

	it('should keep the mark of a waiting chapter while another one advances', () => {
		const progress = (chapterId: string, status: string) =>
			[chapterId, { chapterId, status, total: 1, current: 0 }] as const;
		const failed = progress('c2', 'error');
		mockDownloadService.downloadProgress$.next(new Map([failed]));
		component.chaptersDownloadStatus.set(new Map([['c2', 'pending']]));

		mockDownloadService.downloadProgress$.next(
			new Map([failed, progress('c1', 'downloading')]),
		);

		expect([...component.chaptersDownloadStatus()]).toEqual([
			['c2', 'pending'],
			['c1', 'downloading'],
		]);
	});

	it('should show the chapters as not downloaded once their book is deleted', async () => {
		mockDownloadService.isChapterDownloaded.and.callFake(
			async (id: string) => id === 'c3',
		);
		component.chapters.set([{ id: 'c1' }, { id: 'c3' }] as any[]);
		component.chaptersDownloadStatus.set(
			new Map([
				['c1', 'downloaded'],
				['c2', 'pending'],
			]),
		);

		mockDownloadService.bookDeleted$.next('another');
		expect(component.chaptersDownloadStatus().size).toBe(2);
		mockDownloadService.bookDeleted$.next('book-1');
		await new Promise((resolve) => setTimeout(resolve));

		expect([...component.chaptersDownloadStatus()]).toEqual([
			['c2', 'pending'],
			['c3', 'downloaded'],
		]);
	});

	it('should not undo what changed while the saved chapters were being checked', async () => {
		let answer!: (saved: boolean) => void;
		mockDownloadService.isChapterDownloaded.and.returnValue(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		component.chapters.set([{ id: 'c1' }] as any[]);
		component.chaptersDownloadStatus.set(new Map([['c2', 'downloaded']]));

		const check = component.checkDownloadedChapters();
		component.chaptersDownloadStatus.set(new Map());
		answer(true);
		await check;

		expect([...component.chaptersDownloadStatus()]).toEqual([
			['c1', 'downloaded'],
		]);
	});

	it('should hold site updates while saving a single chapter', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		const fullChapter = new Subject<any>();
		mockChapterService.getChapter.and.returnValue(fullChapter);
		mockBookService.getBook = () => of({ id: 'book-1' });
		const save = jasmine.createSpy('save').and.resolveTo(true);
		mockDownloadService.startBookDownload = async () => save;
		fixture.componentRef.setInput('bookBasic', { id: 'book-1' });

		const download = component.downloadChapter({ id: 'c1' } as any);
		expect(ongoingWork.isWorking()).toBeTrue();

		fullChapter.next({ id: 'c1' });
		await download;
		expect(save).toHaveBeenCalled();
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	describe('chapter rows', () => {
		const renderChapters = async (chapters: any[], languages: string[]) => {
			mockBookService.getChapters.and.returnValue(
				of({
					data: chapters,
					nextCursor: null,
					hasNextPage: false,
					availableLanguages: languages,
				}),
			);
			await fixture.whenStable();
			component.loadChapters();
			fixture.detectChanges();
			await fixture.whenStable();
			fixture.detectChanges();
			return fixture.nativeElement.querySelector(
				'#chapters',
			) as HTMLElement;
		};
		const names = (root: Element) =>
			Array.from(root.querySelectorAll('.chapter-name')).map((el) =>
				el.textContent?.trim(),
			);

		it('groups only the chapters that exist in more than one language', async () => {
			const tab = await renderChapters(
				[
					{
						id: 'a',
						index: 1,
						title: 'Início',
						languageCode: 'pt-BR',
					},
					{ id: 'b', index: 1, title: null, languageCode: 'en' },
					{ id: 'c', index: 2, title: 'Fim', languageCode: 'pt-BR' },
				],
				['pt-BR', 'en'],
			);

			const groups = tab.querySelectorAll('app-chapter-group');
			expect(groups.length).toBe(1);
			expect(groups[0].textContent).toContain('2 idiomas');
			// Without a title the row would be blank, so it falls back to the number.
			expect(names(groups[0]).sort()).toEqual(['Capítulo 1', 'Início']);
			expect(names(tab)).toContain('Capítulo 2 - Fim');
		});

		it('shows the status only of chapters that are not ready to read', async () => {
			const tab = await renderChapters(
				[
					{ id: 'a', index: 1, scrapingStatus: ScrapingStatus.READY },
					{
						id: 'b',
						index: 2,
						scrapingStatus: ScrapingStatus.PROCESSING,
					},
					{ id: 'c', index: 3, scrapingStatus: ScrapingStatus.ERROR },
				],
				['pt-BR'],
			);

			const statuses = Array.from(
				tab.querySelectorAll('.scraping-status'),
			).map((el) => el.textContent?.trim());
			expect(statuses).toEqual(['Processando', 'Erro']);
		});

		it('selects the chapter instead of opening it while selecting', async () => {
			const tab = await renderChapters([{ id: 'c1', index: 1 }], []);
			const navigate = spyOn(
				TestBed.inject(Router),
				'navigateByUrl',
			).and.resolveTo(true);
			const row = tab.querySelector('.chapter') as HTMLElement;

			component.toggleChaptersSelectionMode();
			fixture.detectChanges();
			row.click();

			expect(component.isChapterSelected('c1')).toBeTrue();
			expect(navigate).not.toHaveBeenCalled();

			component.toggleChaptersSelectionMode();
			fixture.detectChanges();
			row.click();
			expect(navigate).toHaveBeenCalled();
		});

		it('downloads from the row without opening the chapter', () => {
			const chapter = { id: 'c1', index: 1 } as any;
			const download = spyOn(component, 'downloadChapter');
			const remove = spyOn(component, 'deleteChapterDownload');
			const click = () => {
				const event = new MouseEvent('click', { cancelable: true });
				component.onDownloadClick(chapter, event);
				return event;
			};

			expect(click().defaultPrevented).toBeTrue();
			expect(download).not.toHaveBeenCalled();

			mockUserService.hasPermission.and.returnValue(true);
			click();
			expect(download).toHaveBeenCalledOnceWith(chapter);

			component.chaptersDownloadStatus.set(
				new Map([['c1', 'downloaded']]),
			);
			click();
			expect(remove).toHaveBeenCalledOnceWith(chapter);
			expect(download).toHaveBeenCalledTimes(1);
		});
	});

	it('removes a related book only while editing', async () => {
		const relation = {
			relationId: 'r1',
			relationType: 'SEQUEL',
			relatedBook: { id: 'b2', title: 'Segunda Forja' },
		} as any;
		const confirm = spyOn(component, 'confirmDeleteRelationship');
		await fixture.whenStable();
		component.modulesLoad[component.tab.relatedBooks].load.set(true);
		component.relatedBooks.set([relation]);
		fixture.detectChanges();
		await fixture.whenStable();
		fixture.detectChanges();
		const removeButton = () =>
			fixture.nativeElement.querySelector(
				'#related-books .remove',
			) as HTMLButtonElement | null;

		expect(
			fixture.nativeElement.querySelector('#related-books app-book-card'),
		).toBeTruthy();
		expect(removeButton()).toBeNull();

		component.toggleEditRelatedBooks();
		fixture.detectChanges();
		removeButton()?.click();
		expect(confirm).toHaveBeenCalledOnceWith(relation);
	});
});
