import { TestBed } from '@angular/core/testing';
import { DownloadProgress } from '@core/models/offline.models';
import { BookMenuService } from '@features/books/services/book-menu.service';
import { DownloadService } from '@features/books/services/download.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { BehaviorSubject } from 'rxjs';
import { DownloadBadgeComponent } from './download-badge.component';

describe('DownloadBadgeComponent', () => {
	const setup = async (downloaded: boolean) => {
		const chapters = new BehaviorSubject<DownloadProgress[]>([]);
		TestBed.configureTestingModule({
			imports: [DownloadBadgeComponent, SharedTestingModule],
			providers: [
				BookMenuService,
				{
					provide: DownloadService,
					useValue: {
						isBookDownloaded: () => Promise.resolve(downloaded),
						getBookDownloadProgress: () => chapters,
					},
				},
			],
		});
		const fixture = TestBed.createComponent(DownloadBadgeComponent);
		fixture.componentRef.setInput('bookId', 'b1');
		fixture.detectChanges();
		await fixture.whenStable();
		fixture.detectChanges();
		return {
			fixture,
			chapters,
			menu: TestBed.inject(BookMenuService),
			element: fixture.nativeElement as HTMLElement,
		};
	};

	const percent = (element: HTMLElement) =>
		element
			.querySelector('[role="progressbar"]')
			?.getAttribute('aria-valuenow');

	const chapter = (
		status: DownloadProgress['status'],
		current: number,
	): DownloadProgress => ({
		bookId: 'b1',
		chapterId: `c${current}`,
		status,
		current,
		total: 10,
	});

	it('marks a downloaded book and nothing else', async () => {
		expect(
			(await setup(true)).element.querySelector('.badge--downloaded'),
		).not.toBeNull();
		TestBed.resetTestingModule();
		expect((await setup(false)).element.querySelector('.badge')).toBeNull();
	});

	it('shows how far the chapters being downloaded are', async () => {
		const { fixture, chapters, element } = await setup(false);

		chapters.next([chapter('downloading', 5), chapter('pending', 0)]);
		fixture.detectChanges();

		expect(percent(element)).toBe('25');
	});

	it('counts the chapters when the whole book is being downloaded', async () => {
		const { fixture, chapters, menu, element } = await setup(false);

		menu.isDownloadingBook.set(true);
		menu.downloadingTotalChapters.set(4);
		menu.downloadingCurrentChapter.set(1);
		chapters.next([chapter('completed', 10), chapter('downloading', 5)]);
		fixture.detectChanges();

		expect(percent(element)).toBe('38');
	});
});
