import { PLATFORM_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { ENVIRONMENT } from '@core/tokens/environment.token';
import { BookService } from '@features/books/services/book.service';
import { DownloadService } from '@features/books/services/download.service';
import { ChapterService } from '@features/reading/services/chapter.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, Subject, throwError } from 'rxjs';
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
		const download = spyOn(downloads, 'downloadChapter').and.returnValues(
			Promise.reject(new Error('sem rede')),
			Promise.resolve(false),
			Promise.resolve(true),
		);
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
