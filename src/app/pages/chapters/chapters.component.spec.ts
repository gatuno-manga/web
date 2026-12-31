import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { HeaderStateService } from '@core/services/browser/header-state.service';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { BookService } from '@features/books/services/book.service';
import {
	BookDeletedError,
	DownloadService,
} from '@features/books/services/download.service';
import { DocumentReaderComponent } from '@features/reading/components/readers';
import { ChapterService } from '@features/reading/services/chapter.service';
import { ReadingProgressService } from '@features/reading/services/reading-progress.service';
import { UnifiedReadingProgressService } from '@features/reading/services/unified-reading-progress.service';
import { SettingsService } from '@features/user/services/settings.service';
import { createEpub } from '@testing/epub';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, ReplaySubject, throwError } from 'rxjs';
import type { Mock } from 'vitest';

import { ChaptersComponent } from './chapters.component';

@Component({ template: '' })
class EmptyPage {
	src = input<unknown>();
	page = input<unknown>();
	zoom = input<unknown>();
	onLoadComplete = input<unknown>();
	onError = input<unknown>();
}

describe('ChaptersComponent', () => {
	let component: ChaptersComponent;
	let fixture: ComponentFixture<ChaptersComponent>;
	const findDiagnosticByReason = (
		errorSpy: Mock,
		reason: string,
	):
		| {
				reason?: string;
				source?: string;
				origin?: string;
		  }
		| undefined =>
		vi
			.mocked(errorSpy)
			.mock.calls.flat()
			.find((entry) => {
				if (!entry || typeof entry !== 'object') {
					return false;
				}

				return (
					(
						entry as {
							reason?: string;
						}
					).reason === reason
				);
			}) as
			| {
					reason?: string;
					source?: string;
					origin?: string;
			  }
			| undefined;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [ChaptersComponent, SharedTestingModule],
		}).compileComponents();

		fixture = TestBed.createComponent(ChaptersComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should show error modal when chapter loading fails', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const showSpy = vi
			.spyOn(modalNotificationService, 'show')
			.mockReturnValue(undefined);
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new Error('boom'),
		);

		await component.loadChapter('chapter-id');

		expect(showSpy).toHaveBeenCalled();

		const [title, description, buttons, type] =
			vi.mocked(showSpy).mock.lastCall!;
		expect(title).toBe('O capítulo não abriu');
		expect(description).toBe('Confira a internet e tente de novo.');
		expect(type).toBe('error');
		expect(buttons.length).toBe(2);
		expect(buttons[0].label).toBe('Voltar');
		expect(buttons[1].label).toBe('Tentar de novo');
	});

	it('should show error modal when resolved chapter is null', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const showSpy = vi
			.spyOn(modalNotificationService, 'show')
			.mockReturnValue(undefined);
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
			undefined,
		);

		await component.loadChapter('chapter-id');

		expect(showSpy).toHaveBeenCalled();
	});

	it('should classify 404 failures as not-found in diagnostics', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		vi.spyOn(modalNotificationService, 'show').mockReturnValue(undefined);
		const errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined);

		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new HttpErrorResponse({ status: 404, statusText: 'Not Found' }),
		);

		await component.loadChapter('chapter-id', false, false, 'route');

		const diagnostic = findDiagnosticByReason(errorSpy, 'not-found');

		expect(diagnostic?.source).toBe('online');
		expect(diagnostic?.origin).toBe('route');
	});

	it('should classify 401 failures as auth in diagnostics', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		vi.spyOn(modalNotificationService, 'show').mockReturnValue(undefined);
		const errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined);

		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }),
		);

		await component.loadChapter('chapter-id', true, false, 'retry-modal');

		const diagnostic = findDiagnosticByReason(errorSpy, 'auth');

		expect(diagnostic?.source).toBe('online');
		expect(diagnostic?.origin).toBe('retry-modal');
	});

	it('should classify null chapter with offline cache as offline-cache-failure', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const downloadService = TestBed.inject(DownloadService);
		vi.spyOn(modalNotificationService, 'show').mockReturnValue(undefined);
		const errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(downloadService, 'isChapterDownloaded').mockResolvedValue(
			true,
		);
		vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
			undefined,
		);

		await component.loadChapter('chapter-id');

		const diagnostic = findDiagnosticByReason(
			errorSpy,
			'offline-cache-failure',
		);

		expect(diagnostic?.source).toBe('offline');
	});

	it('should not reopen the same chapter load error modal while it is active', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const showSpy = vi.spyOn(modalNotificationService, 'show');
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new Error('boom'),
		);

		await component.loadChapter('chapter-id');
		await component.loadChapter('chapter-id');

		expect(showSpy).toHaveBeenCalledTimes(1);
	});

	it('should keep modal closed after manual dismiss until explicit retry', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const notificationService = TestBed.inject(NotificationService);
		const showSpy = vi.spyOn(modalNotificationService, 'show');
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new Error('boom'),
		);

		await component.loadChapter('chapter-id');
		expect(showSpy).toHaveBeenCalledTimes(1);

		notificationService.dismissModal();
		fixture.detectChanges();

		await component.loadChapter('chapter-id');
		expect(showSpy).toHaveBeenCalledTimes(1);
	});

	it('should allow reopening after explicit retry action', async () => {
		const modalNotificationService = TestBed.inject(
			ModalNotificationService,
		);
		const notificationService = TestBed.inject(NotificationService);
		const showSpy = vi.spyOn(modalNotificationService, 'show');
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		vi.spyOn(component as any, 'resolveChapterData').mockRejectedValue(
			new Error('boom'),
		);

		await component.loadChapter('chapter-id');
		expect(showSpy).toHaveBeenCalledTimes(1);

		const buttons = vi.mocked(showSpy).mock.lastCall![2] as Array<{
			callback?: () => void;
		}>;

		notificationService.dismissModal();
		buttons[1].callback?.();
		await Promise.resolve();

		expect(showSpy).toHaveBeenCalledTimes(2);
	});

	it('should fetch book data early when bookId is available in params', async () => {
		// Reset testing module to allow fresh configuration for this test
		TestBed.resetTestingModule();

		const paramMap$ = new ReplaySubject(1);
		paramMap$.next(
			convertToParamMap({
				id: 'test-book-id',
				chapter: 'test-chapter-id',
			}),
		);

		const mockActivatedRoute = {
			paramMap: paramMap$,
			snapshot: {
				paramMap: convertToParamMap({
					id: 'test-book-id',
					chapter: 'test-chapter-id',
				}),
			},
		};

		await TestBed.configureTestingModule({
			imports: [ChaptersComponent, SharedTestingModule],
			providers: [
				{ provide: ActivatedRoute, useValue: mockActivatedRoute },
			],
		}).compileComponents();

		const bookService = TestBed.inject(BookService);
		const getBookSpy = vi.spyOn(bookService, 'getBook').mockReturnValue(
			of({
				blurHash: 'test-hash',
				metadata: { width: 100, height: 200 },
			} as any),
		);

		const newFixture = TestBed.createComponent(ChaptersComponent);
		const newComponent = newFixture.componentInstance;
		newFixture.detectChanges();

		expect(getBookSpy).toHaveBeenCalledWith('test-book-id');
		expect(newComponent.bookBlurHash()).toBe('test-hash');
	});

	describe('storing the page in view', () => {
		let saveSpy: Mock;
		let answer: (progress: { pageIndex: number }) => void;
		let loaded: Promise<void>;
		const show = (pageIndex: number) =>
			component.onImageProgress({ pageIndex, totalPages: 10 });
		const savedPages = () =>
			vi.mocked(saveSpy).mock.calls.map(([, , pageIndex]) => pageIndex);

		beforeEach(async () => {
			const progressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			vi.spyOn(progressService, 'getProgress').mockReturnValue(
				new Promise((resolve) => {
					answer = resolve as typeof answer;
				}),
			);
			saveSpy = vi
				.spyOn(progressService, 'saveProgress')
				.mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				id: 'ch-1',
				bookId: 'book-1',
				index: 1,
				contentType: 'image',
				pages: Array.from({ length: 10 }, () => ({})),
			});
			loaded = component.loadChapter('ch-1');
			while (!component.chapter()) {
				await new Promise((resolve) => setTimeout(resolve));
			}
		});

		it('should wait for the saved position, because the first pages in view would win over it', async () => {
			show(1);
			expect(saveSpy).not.toHaveBeenCalled();

			answer({ pageIndex: 4 });
			await loaded;
			show(5);
			expect(saveSpy).toHaveBeenCalledTimes(1);
			expect(saveSpy).toHaveBeenCalledWith('ch-1', 'book-1', 5);
		});

		it('should follow the reader back as well as forward', async () => {
			answer({ pageIndex: 4 });
			await loaded;
			for (const page of [4, 5, 3, 3, 2]) show(page);

			expect(savedPages()).toEqual([5, 3, 2]);
		});

		it('should not take the way down to the saved page for going back', async () => {
			answer({ pageIndex: 4 });
			await loaded;
			for (const page of [0, 1, 4, 3]) show(page);

			expect(savedPages()).toEqual([3]);
		});

		it('should save going back in a text, which opens up to one page before the saved one', async () => {
			answer({ pageIndex: 4 });
			await loaded;
			show(3);
			expect(savedPages()).toEqual([]);

			show(2);
			expect(savedPages()).toEqual([2]);
		});

		for (const contentType of ['text', 'document'] as const) {
			describe(`in a ${contentType} chapter that waits for the reader to move`, () => {
				const report = (pageIndex: number, scrollPercentage: number) =>
					component.onTextProgress({
						pageIndex,
						totalPages: 10,
						scrollPercentage,
					});
				let markSpy: Mock;

				beforeEach(() => {
					markSpy = vi
						.spyOn(
							TestBed.inject(UnifiedReadingProgressService),
							'markChapterRead',
						)
						.mockResolvedValue(undefined);
					component.chapter.update(
						(chapter) => chapter && { ...chapter, contentType },
					);
					component['isWaitingForReader'] = true;
				});

				it('should not take the move for reaching the saved page', async () => {
					answer({ pageIndex: 6 });
					await loaded;
					report(0, 90);
					expect(markSpy).not.toHaveBeenCalled();

					component.onReaderMove();
					report(2, 20);

					expect(markSpy).toHaveBeenCalledTimes(1);

					expect(markSpy).toHaveBeenCalledWith('ch-1');
					expect(savedPages()).toEqual([]);
					report(6, 60);
					report(7, 70);
					expect(savedPages()).toEqual([7]);
				});

				it('should still wait for the saved position after a move', async () => {
					component.onReaderMove();
					report(1, 10);
					expect(savedPages()).toEqual([]);

					answer({ pageIndex: 6 });
					await loaded;
					report(2, 20);
					expect(savedPages()).toEqual([]);
				});
			});
		}
	});

	describe('restoring the saved position', () => {
		const openChapterSavedAt = async (
			pageIndex: number,
			chapter: {
				contentType: string;
				pages: unknown[];
			},
		) => {
			vi.spyOn(
				TestBed.inject(UnifiedReadingProgressService),
				'getProgress',
			).mockResolvedValue({ pageIndex } as any);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				id: 'ch-1',
				bookId: 'book-1',
				bookTitle: 'Test Book',
				index: 1,
				totalChapters: 10,
				...chapter,
			});
			await component.loadChapter('ch-1');
		};
		const pages = Array.from({ length: 10 }, (_, i) => ({
			index: String(i),
			path: `/p/${i}.jpg`,
		}));

		const useReader = (name: string, textContent = 'texto') => {
			const reader = {
				scrollToPage: vi.fn().mockName('scrollToPage'),
				contentRef: () => ({ nativeElement: { textContent } }),
			};
			// The component looks for its reader again on every render.
			Object.defineProperty(component, name, {
				get: () => reader,
				set: () => {},
				configurable: true,
			});
			return reader.scrollToPage;
		};
		const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

		for (const { contentType, reader } of [
			{ contentType: 'text', reader: 'textReader' },
			{ contentType: 'document', reader: 'documentReader' },
		]) {
			it(`should return to the saved position of a ${contentType} chapter, which has no pages`, async () => {
				const scrollSpy = useReader(reader);
				await openChapterSavedAt(4, { contentType, pages: [] });
				await settle(250);
				expect(scrollSpy).toHaveBeenCalledTimes(1);
				expect(scrollSpy).toHaveBeenCalledWith(4);
			});
		}

		it('should open a text on the page it was left at, not on the one before', async () => {
			const save = vi
				.spyOn(
					TestBed.inject(UnifiedReadingProgressService),
					'saveProgress',
				)
				.mockResolvedValue(undefined);
			const reported: number[] = [];
			vi.spyOn(component, 'onTextProgress').mockImplementation(
				(event) => {
					reported.push(event.pageIndex);
				},
			);
			const text = {
				contentType: 'text',
				contentFormat: 'html',
				content: `<p>${'palavra '.repeat(67)}</p>`.repeat(100),
				pages: [],
			};
			fixture.autoDetectChanges();
			await openChapterSavedAt(5, text);
			await settle(1000);

			expect(component.textReader?.getVirtualPages()).toBe(23);
			expect(reported.at(-1)).toBe(5);
			expect(save).not.toHaveBeenCalled();
			window.scrollTo(0, 0);
		});

		it('should wait for a reader that takes longer to load', async () => {
			await openChapterSavedAt(4, { contentType: 'text', pages: [] });
			await settle(250);
			const scrollSpy = useReader('textReader');
			await settle(250);
			expect(scrollSpy).toHaveBeenCalledTimes(1);
			expect(scrollSpy).toHaveBeenCalledWith(4);
		});

		it('should wait for the text to be rendered, because an empty reader cannot scroll', async () => {
			const emptyScrollSpy = useReader('textReader', ' ');
			await openChapterSavedAt(4, { contentType: 'text', pages: [] });
			await settle(250);
			expect(emptyScrollSpy).not.toHaveBeenCalled();

			const scrollSpy = useReader('textReader');
			await settle(250);
			expect(scrollSpy).toHaveBeenCalledTimes(1);
			expect(scrollSpy).toHaveBeenCalledWith(4);
		});

		it('should stop waiting for a chapter whose text never shows up', async () => {
			(component as any).READER_WAIT_LIMIT_MS = 400;
			useReader('textReader', '');
			await openChapterSavedAt(4, { contentType: 'text', pages: [] });
			await settle(700);

			const scrollSpy = useReader('textReader');
			await settle(300);
			expect(scrollSpy).not.toHaveBeenCalled();
		});

		it('should not give a text chapter a position measured in a tenth of the text', async () => {
			await openChapterSavedAt(4, { contentType: 'text', pages: [] });
			expect(component.savedPageIndex()).toBe(0);
		});

		it('should not move a chapter opened while the previous position was loading', async () => {
			const scrollSpy = useReader('imageReader');
			await openChapterSavedAt(4, { contentType: 'image', pages });
			(component as any).currentLoadRequestId += 1;
			await settle(250);
			expect(scrollSpy).not.toHaveBeenCalled();
		});

		it('should start over an image chapter that was read to the last page', async () => {
			await openChapterSavedAt(9, { contentType: 'image', pages });
			expect(component.savedPageIndex()).toBe(0);
		});
	});

	describe('saved position of a PDF', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const loadPdf = async () => {
			component.documentReader?.pdfPageComponent.set(EmptyPage);
			component.documentReader?.onPdfLoaded({
				numPages: 10,
				getPage: async () => ({
					getViewport: () => ({ width: 600, height: 800 }),
				}),
			} as any);
			await wait(500);
		};
		let saveSpy: Mock;
		let readSpy: Mock;
		let answerProgress: (pageIndex?: number) => void;

		beforeEach(async () => {
			vi.spyOn(
				DocumentReaderComponent.prototype as any,
				'loadPdfComponent',
			).mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockImplementation(
				async (id: unknown) => {
					// Long enough for the reader of the last chapter to go away.
					await wait(50);
					return {
						id,
						bookId: 'b',
						index: 1,
						contentType: 'document',
						documentFormat: 'pdf',
						documentPath: `/${id}.pdf`,
						pages: [],
					};
				},
			);
			const progress = TestBed.inject(UnifiedReadingProgressService);
			saveSpy = vi
				.spyOn(progress, 'saveProgress')
				.mockReturnValue(undefined as never);
			readSpy = vi
				.spyOn(progress, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(progress, 'getProgress').mockImplementation((id) =>
				id === 'A'
					? Promise.resolve({ pageIndex: 8 } as any)
					: new Promise((resolve) => {
							answerProgress = (pageIndex) =>
								resolve(
									pageIndex === undefined
										? undefined
										: ({ pageIndex } as any),
								);
						}),
			);
			fixture.autoDetectChanges();
			await component.loadChapter('A');
			await wait(50);
			void component.loadChapter('B');
			await wait(150);
			component['cdr'].markForCheck();
			await wait(50);
			expect(component.documentReader?.src()).toBe('/B.pdf');
		});

		afterEach(() => window.scrollTo(0, 0));

		it('should not be passed on to the next chapter', async () => {
			answerProgress();
			await loadPdf();
			expect(saveSpy).not.toHaveBeenCalledWith('B', 'b', 8);
			expect(readSpy).not.toHaveBeenCalled();
			expect(component.currentPage()).toBe(0);
		});

		it('should be restored when it arrives after the PDF', async () => {
			await loadPdf();
			expect(saveSpy).not.toHaveBeenCalled();
			answerProgress(4);
			await wait(500);
			expect(component.currentPage()).toBe(4);
			expect(readSpy).not.toHaveBeenCalled();
		});

		it('should be restored when it arrives before the PDF', async () => {
			answerProgress(4);
			await wait(300);
			await loadPdf();
			expect(component.currentPage()).toBe(4);
			expect(readSpy).not.toHaveBeenCalled();
		});
	});

	describe('double click on the pages', () => {
		const doubleClick = (contentType: string, selection: string) => {
			component.chapter.set({ contentType } as any);
			vi.spyOn(window, 'getSelection').mockReturnValue({
				toString: () => selection,
			} as Selection);
			const nextPageSpy = vi
				.spyOn(component, 'nextPage')
				.mockResolvedValue(undefined);
			component.onPagesDoubleClick({
				currentTarget: {
					getBoundingClientRect: () => ({ top: 0, height: 100 }),
				},
				clientY: 80,
			} as unknown as MouseEvent);
			return nextPageSpy;
		};

		for (const contentType of ['text', 'document']) {
			it(`should select the word instead of leaving a ${contentType} chapter`, () => {
				expect(
					doubleClick(contentType, 'palavra'),
				).not.toHaveBeenCalled();
			});
		}

		it('should advance on an image even when the browser selects text around it', () => {
			expect(doubleClick('image', '1')).toHaveBeenCalledTimes(1);
		});

		it('should advance on an empty area of a text chapter', () => {
			expect(doubleClick('text', '')).toHaveBeenCalledTimes(1);
		});
	});

	describe('explicit chapter read marking', () => {
		const mockChapter = {
			id: 'ch-1',
			bookId: 'book-1',
			bookTitle: 'Test Book',
			title: 'Chapter 1',
			originalUrl: '',
			index: 1,
			totalChapters: 10,
			contentType: 'image' as const,
			pages: Array.from({ length: 10 }, (_, i) => ({
				index: String(i),
				path: `/p/${i}.jpg`,
			})),
		};

		it('should not mark chapter read on raw open or below 80% progress', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			vi.spyOn(
				userTokenService,
				'hasValidAccessTokenSignal',
			).mockReturnValue(true);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
				mockChapter,
			);
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-1');
			expect(markSpy).not.toHaveBeenCalled();

			component.onImageProgress({
				pageIndex: 4,
				totalPages: 10,
				scrollPercentage: 50,
			});
			expect(markSpy).not.toHaveBeenCalled();
		});

		it('should mark chapter read once when reaching >= 80% progress for signed-in users', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			vi.spyOn(
				userTokenService,
				'hasValidAccessTokenSignal',
			).mockReturnValue(true);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
				mockChapter,
			);
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-1');

			component.onImageProgress({
				pageIndex: 7,
				totalPages: 10,
				scrollPercentage: 80,
			});
			component.onImageProgress({
				pageIndex: 8,
				totalPages: 10,
				scrollPercentage: 90,
			});

			expect(markSpy).toHaveBeenCalledTimes(1);
			expect(markSpy).toHaveBeenCalledWith('ch-1');
		});

		it('should mark chapter read on markChapterAsCompleted even for text chapters below 80%', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			vi.spyOn(
				userTokenService,
				'hasValidAccessTokenSignal',
			).mockReturnValue(true);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(
				readingProgressService,
				'saveProgressImmediate',
			).mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				...mockChapter,
				id: 'ch-text',
				contentType: 'text',
				pages: [],
			});
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-text');
			await (component as any).markChapterAsCompleted();

			expect(markSpy).toHaveBeenCalledTimes(1);
			expect(markSpy).toHaveBeenCalledWith('ch-text');
		});

		it('should not discard progress still waiting to be sent when completing a chapter', async () => {
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			const cancelSpy = vi
				.spyOn(readingProgressService, 'cancelPendingSync')
				.mockReturnValue(undefined);
			vi.spyOn(
				readingProgressService,
				'markChapterRead',
			).mockResolvedValue(undefined);
			vi.spyOn(
				readingProgressService,
				'saveProgressImmediate',
			).mockResolvedValue(undefined);
			component.chapter.set(mockChapter);

			await (component as any).markChapterAsCompleted();

			expect(cancelSpy).not.toHaveBeenCalled();
		});

		it('should not mark chapter read for guest / anonymous users', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const chapterService = TestBed.inject(ChapterService);
			const localProgressService = TestBed.inject(ReadingProgressService);
			vi.spyOn(
				userTokenService,
				'hasValidAccessToken',
				'get',
			).mockReturnValue(false);
			vi.spyOn(
				userTokenService,
				'hasValidRefreshToken',
				'get',
			).mockReturnValue(false);
			const httpSpy = vi
				.spyOn(chapterService, 'markAsRead')
				.mockReturnValue(undefined as never);
			const enqueueSpy = vi
				.spyOn(localProgressService, 'enqueuePendingReadMark')
				.mockReturnValue(undefined as never);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
				mockChapter,
			);
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-1');
			component.onImageProgress({
				pageIndex: 9,
				totalPages: 10,
				scrollPercentage: 100,
			});
			await (component as any).markChapterAsCompleted();

			expect(httpSpy).not.toHaveBeenCalled();
			expect(enqueueSpy).not.toHaveBeenCalled();
		});

		it('should NOT mark document chapter read on raw open before PDF loads, and SHOULD mark read at >= 80% after load', async () => {
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				...mockChapter,
				id: 'ch-doc',
				contentType: 'document',
				pages: [],
				documentPath: 'https://example.com/doc.pdf',
			});
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-doc');
			expect(markSpy).not.toHaveBeenCalled();

			component.onDocumentProgress({
				pageIndex: 7,
				totalPages: 10,
			});
			expect(markSpy).toHaveBeenCalledTimes(1);
			expect(markSpy).toHaveBeenCalledWith('ch-doc');
		});

		it('should NOT mark chapter read when totalPages is 0', async () => {
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue(
				mockChapter,
			);
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-1');

			component.onImageProgress({ pageIndex: 0, totalPages: 0 });
			component.onDocumentProgress({
				pageIndex: 0,
				totalPages: 0,
			});

			expect(markSpy).not.toHaveBeenCalled();
		});

		it('should only mark chapter read on chapter transition when direction is next, not previous', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			const downloadService = TestBed.inject(DownloadService);
			vi.spyOn(
				userTokenService,
				'hasValidAccessTokenSignal',
			).mockReturnValue(true);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(
				readingProgressService,
				'saveProgressImmediate',
			).mockResolvedValue(undefined);
			vi.spyOn(downloadService, 'isChapterDownloaded').mockResolvedValue(
				true,
			);
			vi.spyOn(component as any, 'navigateToChapter').mockReturnValue(
				undefined,
			);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				...mockChapter,
				previous: 'ch-0',
				next: 'ch-2',
			});
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-1');

			await component.previousPage();
			expect(markSpy).not.toHaveBeenCalled();

			await component.nextPage();
			expect(markSpy).toHaveBeenCalledTimes(1);
			expect(markSpy).toHaveBeenCalledWith('ch-1');
		});

		it('should mark offline-downloaded chapter read when reaching >= 80%', async () => {
			const userTokenService = TestBed.inject(UserTokenService);
			const readingProgressService = TestBed.inject(
				UnifiedReadingProgressService,
			);
			const downloadService = TestBed.inject(DownloadService);
			vi.spyOn(
				userTokenService,
				'hasValidAccessTokenSignal',
			).mockReturnValue(true);
			const markSpy = vi
				.spyOn(readingProgressService, 'markChapterRead')
				.mockResolvedValue(undefined);
			vi.spyOn(downloadService, 'isChapterDownloaded').mockResolvedValue(
				true,
			);
			vi.spyOn(downloadService, 'getChapter').mockResolvedValue({
				id: 'ch-offline',
				bookId: 'book-1',
				index: 1,
				title: 'Offline Chapter',
				contentType: 'image',
				pages: new Array(10)
					.fill(null)
					.map(() => new Blob(['img'], { type: 'image/png' })),
			} as any);
			vi.spyOn(downloadService, 'getBook').mockResolvedValue(undefined);
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);

			await component.loadChapter('ch-offline');
			component.onImageProgress({ pageIndex: 8, totalPages: 10 });

			expect(markSpy).toHaveBeenCalledTimes(1);
			expect(markSpy).toHaveBeenCalledWith('ch-offline');
		});
	});

	describe('object URLs of an offline chapter', () => {
		let live: Set<string>;

		beforeEach(() => {
			live = new Set();
			const create = URL.createObjectURL.bind(URL);
			vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
				const url = create(blob);
				live.add(url);
				return url;
			});
			vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
				live.delete(url);
			});
			vi.spyOn(
				component as any,
				'restoreReadingProgress',
			).mockResolvedValue(undefined);
			const downloads = TestBed.inject(DownloadService);
			vi.spyOn(downloads, 'isChapterDownloaded').mockImplementation(
				async (id) => id !== 'online',
			);
			vi.spyOn(downloads, 'getBook').mockResolvedValue(undefined);
			vi.spyOn(downloads, 'getChapter').mockImplementation(
				async (id) =>
					({
						id,
						bookId: 'b1',
						index: 1,
						title: id,
						contentType: 'document',
						pages: [new Blob(['page'])],
						document: new Blob(['pdf']),
					}) as any,
			);
			vi.spyOn(
				TestBed.inject(ChapterService),
				'getChapter',
			).mockReturnValue(of({ id: 'online', index: 2, pages: [] } as any));
		});

		it('should be freed when another chapter opens, downloaded or not', async () => {
			await component.loadChapter('first');
			const first = [...live];
			expect(first).toContain(component.chapter()?.documentPath ?? '');
			expect(first.length).toBe(2);

			await component.loadChapter('second');
			expect(live.size).toBe(2);
			expect(first.some((url) => live.has(url))).toBe(false);

			await component.loadChapter('online');
			expect(live.size).toBe(0);
		});

		it('should open a downloaded EPUB and free its file and pictures', async () => {
			(
				TestBed.inject(DownloadService).getChapter as Mock
			).mockImplementation(async (id: string) => ({
				id,
				bookId: 'b1',
				index: 1,
				title: id,
				contentType: 'document',
				documentFormat: 'epub',
				pages: [],
				document: new Blob([createEpub()]),
			}));
			const article = (): Element | null =>
				fixture.nativeElement.querySelector('article');
			const open = async (id: string) => {
				await component.loadChapter(id);
				for (let i = 0; i < 100 && !article(); i++) {
					await new Promise((resolve) => setTimeout(resolve, 20));
					fixture.detectChanges();
				}
				component.epubReader()?.scrollToPage(5);
				fixture.detectChanges();
			};

			await open('first');
			expect(article()?.textContent).toContain('O barco rangia.');
			const first = [...live];
			expect(first).toContain(component.chapter()?.documentPath ?? '');
			expect(first.length).toBeGreaterThan(1);

			const next = component.loadChapter('second');
			fixture.detectChanges();
			await next;
			expect(first.some((url) => live.has(url))).toBe(false);

			await open('second');
			fixture.destroy();
			expect(live.size).toBe(0);
		});

		it('should be freed when the reader closes, even while the chapter loads', async () => {
			await component.loadChapter('first');
			const loading = component.loadChapter('second');
			fixture.destroy();
			await loading;
			expect(live.size).toBe(0);
		});

		it('should keep the URLs of the open chapter when an older load ends late', async () => {
			const downloads = TestBed.inject(DownloadService);
			const getChapter = downloads.getChapter as Mock;
			const chapter = await downloads.getChapter('slow');
			let finish: (value: unknown) => void = () => {};
			getChapter
				.mockReturnValueOnce(
					new Promise((resolve) => {
						finish = resolve;
					}),
				)
				.mockReturnValueOnce(
					Promise.resolve({ ...chapter, id: 'second' }),
				);

			const slow = component.loadChapter('slow');
			await component.loadChapter('second');
			finish(chapter);
			await slow;

			const shown = component.chapter();
			expect(shown?.id).toBe('second');
			expect(live).toContain(shown?.documentPath ?? '');
			expect(live).toContain(shown?.pages[0].path ?? '');
		});
	});

	describe('chapter saved without some pages', () => {
		const blob = (name: string) => new Blob([name], { type: 'image/png' });
		const partial = {
			id: 'c1',
			bookId: 'b1',
			index: 3,
			title: 'Parcial',
			contentType: 'image',
			status: 'partial',
			pages: [blob('0'), blob('2'), blob('4')],
			missingPages: [1, 3],
			next: 'c2',
		};
		const whole = {
			...partial,
			status: 'completed',
			missingPages: undefined,
			pages: ['0', '1', '2', '3', '4'].map(blob),
		};
		const fromNetwork = {
			id: 'c1',
			bookId: 'b1',
			index: 3,
			next: 'c2',
			contentType: 'image',
			pages: ['0', '1', '2', '3', '4'].map((index) => ({
				index,
				path: `/api/data/${index}.png`,
			})),
		};
		let saved: Record<string, unknown> | undefined;
		let save: Mock;
		let downloads: DownloadService;
		let request: Mock;
		let progress: UnifiedReadingProgressService;
		let toasts: NotificationService;

		const goOffline = () => window.dispatchEvent(new Event('offline'));
		const goOnline = () => window.dispatchEvent(new Event('online'));
		// Not whenStable(), which waits until the notifications go away.
		const settle = async () => {
			for (let i = 0; i < 3; i++) {
				await new Promise((resolve) => setTimeout(resolve, 10));
				fixture.detectChanges();
			}
		};
		const host = (): HTMLElement => fixture.nativeElement;
		const resumeButton = () =>
			host().querySelector<HTMLButtonElement>('.missing-pages button');
		const placeholders = () =>
			[...host().querySelectorAll('.missing-page p:first-child')].map(
				(p) => p.textContent?.trim(),
			);
		const lastToast = () => toasts.toasts().at(-1);
		const resume = async () => {
			resumeButton()?.click();
			while (component['isResuming']()) {
				await new Promise((resolve) => setTimeout(resolve));
			}
			await settle();
		};
		const open = async () => {
			await component.loadChapter('c1');
			await settle();
		};

		beforeEach(() => {
			saved = partial;
			downloads = TestBed.inject(DownloadService);
			progress = TestBed.inject(UnifiedReadingProgressService);
			toasts = TestBed.inject(NotificationService);
			vi.spyOn(downloads, 'getChapter').mockImplementation(
				async (id) => (id === 'c1' ? saved : undefined) as any,
			);
			vi.spyOn(downloads, 'isChapterDownloaded').mockImplementation(
				async (id) =>
					id === 'c1' && !!saved && saved['status'] !== 'partial',
			);
			vi.spyOn(downloads, 'getBook').mockResolvedValue(undefined);
			save = vi
				.fn()
				.mockName('save')
				.mockImplementation(async () => {
					saved = whole;
					return true;
				});
			vi.spyOn(downloads, 'startBookDownload').mockResolvedValue(save);
			vi.spyOn(TestBed.inject(BookService), 'getBook').mockReturnValue(
				of({ id: 'b1' } as any),
			);
			request = vi
				.spyOn(TestBed.inject(ChapterService), 'getChapter')
				.mockReturnValue(of(fromNetwork as any));
			vi.spyOn(progress, 'getProgress').mockResolvedValue(undefined);
			vi.spyOn(progress, 'saveProgress').mockResolvedValue(undefined);
			vi.spyOn(progress, 'saveProgressImmediate').mockResolvedValue(
				undefined,
			);
			vi.spyOn(progress, 'markChapterRead').mockResolvedValue(undefined);
			vi.spyOn(console, 'error').mockReturnValue(undefined);
		});

		afterEach(goOnline);

		it('should not scroll the page that the reader went to after leaving', async () => {
			await open();
			fixture.destroy();
			document.body.style.height = '5000px';
			window.scrollTo(0, 1000);
			await new Promise((resolve) => setTimeout(resolve, 300));
			const { scrollY } = window;
			document.body.style.height = '';
			expect(scrollY).toBe(1000);
		});

		it('should not scroll a chapter opened right after another to the top', async () => {
			await open();
			(progress.getProgress as Mock).mockReturnValue(
				new Promise(() => undefined),
			);
			void component.loadChapter('c1');
			document.body.style.height = '5000px';
			window.scrollTo(0, 1000);
			await new Promise((resolve) => setTimeout(resolve, 300));
			const { scrollY } = window;
			document.body.style.height = '';
			expect(scrollY).toBe(1000);
		});

		it('should open offline with each missing page in its place', async () => {
			goOffline();
			await open();

			expect(request).not.toHaveBeenCalled();
			expect(
				component.chapter()?.pages.map((page) => !!page.missing),
			).toEqual([false, true, false, true, false]);
			expect(component.positionLabel()).toBe('1 de 5');
			expect(placeholders()).toEqual([
				'A página 2 não foi baixada.',
				'A página 4 não foi baixada.',
			]);
			expect(
				host().querySelector('.missing-pages')?.textContent,
			).toContain('faltam 2 páginas');
			expect(lastToast()?.message).toContain('faltam 2 páginas');
			expect(resumeButton()).toBeNull();
		});

		for (const status of [0, 504]) {
			it(`should open the saved pages when the server is out of reach (${status}) but the device has a network`, async () => {
				request.mockReturnValue(
					throwError(() => new HttpErrorResponse({ status })),
				);
				await open();
				expect(placeholders().length).toBe(2);
				expect(resumeButton()).not.toBeNull();
			});
		}

		it('should not hide an answer of the server behind the saved pages', async () => {
			request.mockReturnValue(
				throwError(() => new HttpErrorResponse({ status: 404 })),
			);
			await open();
			expect(component.chapter()).toBeNull();
		});

		it('should not count as read a chapter whose missing pages were skipped', async () => {
			goOffline();
			await open();
			component.onImageProgress({ pageIndex: 4, totalPages: 5 });

			expect(progress.saveProgress).toHaveBeenCalledWith('c1', 'b1', 4);
			expect(progress.markChapterRead).not.toHaveBeenCalled();

			saved = partial;
			goOnline();
			const navigate = vi
				.spyOn(component as any, 'navigateToChapter')
				.mockReturnValue(undefined);
			await component.nextPage();
			expect(navigate).toHaveBeenCalledWith('c2');
			expect(progress.markChapterRead).not.toHaveBeenCalled();
			expect(progress.saveProgressImmediate).not.toHaveBeenCalled();
		});

		it('should resume in place when the connection comes back', async () => {
			goOffline();
			await open();
			const before = component.chapter()?.pages ?? [];
			// A chapter without a saved position goes to the top after a while.
			await new Promise((resolve) => setTimeout(resolve, 250));
			component.imageReader?.scrollToPage(2);
			await settle();
			component.onImageProgress({ pageIndex: 2, totalPages: 5 });
			const page = host().querySelector('#page-2') as HTMLElement;
			const { top } = page.getBoundingClientRect();
			expect(window.scrollY).toBeGreaterThan(0);

			goOnline();
			fixture.detectChanges();
			await resume();
			expect(page.getBoundingClientRect().top).toBeCloseTo(top, 0);

			expect(downloads.startBookDownload).toHaveBeenCalledTimes(1);

			expect(downloads.startBookDownload).toHaveBeenCalledWith('b1');
			expect(save).toHaveBeenCalledTimes(1);
			expect(save).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'b1' }),
				expect.objectContaining({ id: 'c1' }),
			);
			const after = component.chapter()?.pages ?? [];
			expect(after.some((page) => page.missing)).toBe(false);
			// Another URL would load again a page already on the screen.
			expect([after[0], after[2], after[4]]).toEqual([
				before[0],
				before[2],
				before[4],
			]);
			expect(component.currentPage()).toBe(2);
			expect(host().querySelector('.missing-pages')).toBeNull();
			expect(lastToast()?.type).toBe('success');

			component.onReaderMove();
			component.onImageProgress({ pageIndex: 4, totalPages: 5 });
			expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
			expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
		});

		it('should offer the same action inside a missing page', async () => {
			await openFromCopy();
			host()
				.querySelector<HTMLButtonElement>('.missing-page button')
				?.click();
			await settle();
			expect(save).toHaveBeenCalledTimes(1);
		});

		const openFromCopy = async () => {
			goOffline();
			await open();
			goOnline();
			fixture.detectChanges();
		};

		it('should open from the network when there is one, and resume from there', async () => {
			await open();
			expect(component.chapter()?.pages).toEqual(fromNetwork.pages);
			expect(placeholders()).toEqual([]);

			await resume();
			expect(save).toHaveBeenCalledTimes(1);
			expect(component.chapter()?.pages).toEqual(fromNetwork.pages);
			expect(resumeButton()).toBeNull();
			expect(lastToast()?.type).toBe('success');
		});

		it('should show the pages that arrived and say how many are still missing', async () => {
			save.mockImplementation(async () => {
				saved = {
					...partial,
					pages: ['0', '1', '2', '4'].map(blob),
					missingPages: [3],
				};
				return false;
			});
			await openFromCopy();
			await resume();

			expect(placeholders()).toEqual(['A página 4 não foi baixada.']);
			expect(resumeButton()?.disabled).toBe(false);
			expect(lastToast()?.type).toBe('warning');
			expect(lastToast()?.message).toContain('falta 1 página');
		});

		describe('on the last page', () => {
			const pause = () => new Promise((r) => setTimeout(r, 300));
			const resumeAtTheEnd = async () => {
				await openFromCopy();
				await pause();
				component.imageReader?.scrollToPage(4);
				await pause();
				expect(component.currentPage()).toBe(4);
				await resume();
				await pause();
			};
			beforeEach(() => document.body.append(host()));

			for (const { name, pageKeys } of [
				{ name: 'the missing pages', pageKeys: undefined },
				{
					name: 'a chapter that was replaced',
					pageKeys: ['a', 'b', 'c', 'd', 'e'],
				},
			]) {
				it(`should not count it as read because ${name} arrived`, async () => {
					(progress.getProgress as Mock).mockResolvedValue({
						pageIndex: 3,
					} as any);
					save.mockImplementation(async () => {
						saved = { ...whole, pageKeys };
						return true;
					});
					await resumeAtTheEnd();
					expect(placeholders()).toEqual([]);
					expect(progress.markChapterRead).not.toHaveBeenCalled();
				});
			}

			it('should not count it as read before 80% because the new pages were still short', async () => {
				const frame = window.frameElement as HTMLElement;
				frame.style.width = '400px';
				frame.style.height = '800px';
				const canvas = document.createElement('canvas');
				canvas.width = 100;
				canvas.height = 400;
				const tall = await new Promise<Blob>((resolve) =>
					canvas.toBlob((image) => resolve(image as Blob)),
				);
				saved = {
					...partial,
					pages: Array(7).fill(tall),
					missingPages: [7, 8, 9],
				};
				save.mockImplementation(async () => {
					saved = { ...whole, pages: Array(10).fill(tall) };
					return true;
				});
				fixture.autoDetectChanges();
				await openFromCopy();
				await pause();
				for (let page = 1; page <= 7; page++) {
					component.imageReader?.scrollToPage(page);
					await pause();
				}
				const { shouldLoadPages } = component.imageReader as any;
				const has = vi
					.spyOn(shouldLoadPages, 'has')
					.mockImplementation(
						(index: unknown) => (index as number) < 7,
					);
				await resume();
				await pause();
				has.mockReset();
				component['cdr'].markForCheck();
				component.imageReader?.['cdr'].markForCheck();
				await pause();
				window.scrollBy(0, 30);
				await pause();
				const height = document.documentElement.scrollHeight;
				const read = window.scrollY / (height - window.innerHeight);
				frame.style.width = '';
				frame.style.height = '';

				expect(read).toBeGreaterThan(0.6);
				expect(read).toBeLessThan(0.8);
				expect(progress.markChapterRead).not.toHaveBeenCalled();
			});

			it('should stay finished when the reader scrolls while the next chapter is on its way', async () => {
				let finishSave = () => {};
				(progress.saveProgressImmediate as Mock).mockReturnValue(
					new Promise<void>((resolve) => {
						finishSave = resolve;
					}),
				);
				const navigate = vi
					.spyOn(TestBed.inject(Router), 'navigate')
					.mockResolvedValue(true);
				await open();
				await pause();
				component.onImageProgress({ pageIndex: 4, totalPages: 5 });
				const saves = progress.saveProgress as Mock;
				saves.mockClear();

				component.chapter.update(
					(chapter) => chapter && { ...chapter, next: 'c2' },
				);
				const leaving = component.nextPage();
				await settle();
				expect(progress.saveProgressImmediate).toHaveBeenCalled();
				component.onImageProgress({ pageIndex: 3, totalPages: 5 });
				expect(saves).not.toHaveBeenCalled();

				// The reader may open a chapter from the list before that.
				await open();
				component.onImageProgress({ pageIndex: 2, totalPages: 5 });
				expect(saves).toHaveBeenCalledTimes(1);
				expect(saves).toHaveBeenCalledWith('c1', 'b1', 2);

				finishSave();
				await leaving;
				expect(navigate).toHaveBeenCalled();
			});

			// It starts over at the top, but nobody has read the first page again.
			for (const { name, reload } of [
				{ name: 'a download replaced it', reload: resume },
				{
					name: 'the server changed it',
					reload: async () => {
						component.refreshChapter();
						// So fast that the same reader stays on the screen.
						while (!component.chapter()) {
							await new Promise((resolve) => setTimeout(resolve));
						}
					},
				},
			]) {
				it(`should keep the last page saved when ${name}`, async () => {
					(progress.getProgress as Mock).mockResolvedValue({
						pageIndex: 4,
					} as any);
					save.mockImplementation(async () => {
						saved = {
							...whole,
							pageKeys: ['a', 'b', 'c', 'd', 'e'],
						};
						return true;
					});
					await openFromCopy();
					await pause();
					component.imageReader?.scrollToPage(4);
					await pause();
					const saves = progress.saveProgress as Mock;
					expect(vi.mocked(saves).mock.lastCall![2]).toBe(4);
					await reload();
					await settle();
					await pause();
					await pause();
					expect(window.scrollY).toBe(0);
					expect(vi.mocked(saves).mock.lastCall![2]).toBe(4);

					component.imageReader?.scrollToPage(1);
					await pause();
					expect(vi.mocked(saves).mock.lastCall![2]).toBe(1);
				});
			}

			it('should count it as read once the reader scrolls', async () => {
				await resumeAtTheEnd();
				window.scrollBy(0, -5);
				await pause();
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count it as read once the reader uses the slider', async () => {
				await resumeAtTheEnd();
				host()
					.querySelector('[role="slider"]')
					?.dispatchEvent(
						new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
					);
				await pause();
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});
		});

		describe('replaced by a chapter of another kind', () => {
			const pause = () => new Promise((r) => setTimeout(r, 300));
			/** Resumes with the reader at a saved page near the end of the new chapter. */
			const resumeInto = async (
				chapter: object,
				pageIndex: number,
				onReload?: () => Promise<void>,
			) => {
				save.mockImplementation(async () => {
					saved = {
						...whole,
						pages: [],
						pageKeys: undefined,
						...chapter,
					};
					return true;
				});
				await openFromCopy();
				await pause();
				component.imageReader?.scrollToPage(4);
				await pause();
				(progress.getProgress as Mock).mockResolvedValue({
					pageIndex,
				} as any);
				fixture.autoDetectChanges();
				await resume();
				await onReload?.();
				await pause();
				await pause();
			};
			const text = (words: number) => ({
				contentType: 'text',
				contentFormat: 'html',
				content: `<p>${'palavra '.repeat(words)}</p>`,
			});
			const epub = {
				contentType: 'document',
				documentFormat: 'epub',
				document: new Blob([createEpub()]),
			};
			const pdf = {
				contentType: 'document',
				documentFormat: 'pdf',
				document: new Blob(['pdf']),
			};
			const loadPdf =
				(numPages: number, height = 800) =>
				async () => {
					component['cdr'].markForCheck();
					await pause();
					component.documentReader?.pdfPageComponent.set(EmptyPage);
					component.documentReader?.onPdfLoaded({
						numPages,
						getPage: async () => ({
							getViewport: () => ({ width: 600, height }),
						}),
					} as any);
					await pause();
				};

			beforeEach(() => {
				document.body.append(host());
				vi.spyOn(
					DocumentReaderComponent.prototype as any,
					'loadPdfComponent',
				).mockResolvedValue(undefined);
			});
			afterEach(() => window.scrollTo(0, 0));

			for (const { name, chapter, pageIndex, onReload } of [
				{ name: 'a text', chapter: text(6000), pageIndex: 18 },
				{
					name: 'a PDF',
					chapter: pdf,
					pageIndex: 8,
					onReload: loadPdf(10),
				},
			]) {
				it(`should count ${name} as read only once the reader scrolls`, async () => {
					await resumeInto(chapter, pageIndex, onReload);
					expect(component.progress()).toBeGreaterThan(80);
					expect(progress.markChapterRead).not.toHaveBeenCalled();

					window.scrollBy(0, 20);
					await pause();
					expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
					expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
				});
			}

			it('should count a text as read once the reader uses the slider', async () => {
				await resumeInto(text(6000), 0);
				component['cdr'].markForCheck();
				await pause();
				host()
					.querySelector('[role="slider"]')
					?.dispatchEvent(
						new KeyboardEvent('keydown', { key: 'End' }),
					);
				await pause();
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count an EPUB as read only once the reader goes to its end', async () => {
				await resumeInto(epub, 5);
				expect(component.epubReader()?.isLastSection()).toBe(true);
				expect(component.progress()).toBeGreaterThan(80);
				expect(progress.markChapterRead).not.toHaveBeenCalled();

				await component.previousPage();
				await pause();
				await component.nextPage();
				await pause();
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count as read an EPUB that ends in a short section, once the reader scrolls', async () => {
				document.body.style.paddingBottom = '200vh';
				await resumeInto(epub, 5);
				window.scrollBy(0, 40);
				await pause();
				window.scrollBy(0, 40);
				await pause();
				document.body.style.paddingBottom = '';
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count a text of one screen as read once the slider goes to its end', async () => {
				await resumeInto(text(5), 0);
				component['cdr'].markForCheck();
				await pause();
				expect(progress.markChapterRead).not.toHaveBeenCalled();
				host()
					.querySelector('[role="slider"]')
					?.dispatchEvent(
						new KeyboardEvent('keydown', { key: 'End' }),
					);
				await pause();
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count a text of one screen as read once the bar is dragged to its end, not on the way', async () => {
				await resumeInto(text(5), 0);
				component['cdr'].markForCheck();
				await pause();
				const bar = component.progressBarRef()?.nativeElement;
				const { left, right } = bar.getBoundingClientRect();
				component.startDrag(
					new MouseEvent('mousedown', { clientX: right }),
				);
				await pause();
				expect(progress.markChapterRead).not.toHaveBeenCalled();
				document.dispatchEvent(
					new MouseEvent('mousemove', { clientX: left }),
				);
				document.dispatchEvent(
					new MouseEvent('mousemove', { clientX: right }),
				);
				document.dispatchEvent(new MouseEvent('mouseup'));
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should count as read a PDF of one page that fits the screen, once the reader scrolls', async () => {
				document.body.style.paddingBottom = '200vh';
				await resumeInto(pdf, 0, loadPdf(1, 200));
				const page = host().querySelector('app-document-reader');
				expect(page?.clientHeight).toBeLessThan(window.innerHeight);
				expect(progress.markChapterRead).not.toHaveBeenCalled();

				window.scrollBy(0, 30);
				await pause();
				document.body.style.paddingBottom = '';
				expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
				expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
			});

			it('should not count as read a PDF of one page opened from the bottom of the old chapter', async () => {
				document.body.style.paddingBottom = '200vh';
				await resumeInto(pdf, 0, loadPdf(1));
				document.body.style.paddingBottom = '';
				expect(progress.markChapterRead).not.toHaveBeenCalled();
			});

			it('should not count as read a PDF of one page that only loaded', async () => {
				await resumeInto(pdf, 0, loadPdf(1));
				expect(component.progress()).toBe(100);
				expect(progress.markChapterRead).not.toHaveBeenCalled();
			});
		});

		it('should show no page of the old version when the chapter was replaced', async () => {
			saved = { ...partial, pageKeys: ['a', 'b', 'c', 'd', 'e'] };
			save.mockImplementation(async () => {
				saved = { ...whole, pageKeys: ['v', 'w', 'x', 'y', 'z'] };
				return true;
			});
			await openFromCopy();
			const before = component.chapter()?.pages.map(({ path }) => path);
			await resume();

			const after = component.chapter()?.pages.map(({ path }) => path);
			expect(after?.length).toBe(5);
			expect(after?.some((path) => before?.includes(path))).toBe(false);
		});

		it('should stop offering the download when the book was deleted meanwhile', async () => {
			save.mockRejectedValue(new BookDeletedError());
			await openFromCopy();
			expect(host().querySelectorAll('.missing-page button').length).toBe(
				2,
			);
			await resume();

			expect(lastToast()?.message).toContain('excluído');
			expect(host().querySelector('.missing-pages')).toBeNull();
			expect(host().querySelector('.missing-page button')).toBeNull();
			expect(placeholders().length).toBe(2);
		});

		it('should say that there is no space, instead of blaming the connection', async () => {
			save.mockRejectedValue(
				new DOMException('The quota', 'QuotaExceededError'),
			);
			await openFromCopy();
			await resume();

			expect(lastToast()?.message).toContain('espaço');
			expect(lastToast()?.message).not.toContain('conexão');
			expect(resumeButton()?.disabled).toBe(false);
		});

		it('should let the reader try again after a failure', async () => {
			save.mockRejectedValue(new Error('sem rede'));
			await openFromCopy();
			await resume();

			expect(lastToast()?.type).toBe('error');
			expect(placeholders().length).toBe(2);
			expect(resumeButton()?.disabled).toBe(false);
		});

		it('should run one download at a time and leave another chapter alone', async () => {
			let finish: (complete: boolean) => void = () => {};
			save.mockReturnValue(
				new Promise((resolve) => {
					finish = resolve;
				}),
			);
			await openFromCopy();
			const resuming = component.downloadMissingPages();
			void component.downloadMissingPages();
			await settle();
			expect(resumeButton()?.disabled).toBe(true);
			expect(downloads.startBookDownload).toHaveBeenCalledTimes(1);

			request.mockReturnValue(of({ ...fromNetwork, id: 'c2' } as any));
			await component.loadChapter('c2');
			saved = whole;
			finish(true);
			await resuming;
			expect(component.chapter()?.id).toBe('c2');
			expect(component.chapter()?.pages).toEqual(fromNetwork.pages);
		});

		it('should go offline to a next chapter that is partial', async () => {
			goOffline();
			await open();
			(downloads.getChapter as Mock).mockResolvedValue(partial as any);
			const navigate = vi
				.spyOn(component as any, 'navigateToChapter')
				.mockReturnValue(undefined);
			await component.nextPage();
			expect(navigate).toHaveBeenCalledWith('c2');
		});

		it('should open a copy of an older version, without status, as whole', async () => {
			saved = { ...whole, status: undefined };
			goOffline();
			await open();
			expect(component.chapter()?.pages.length).toBe(5);
			expect(placeholders()).toEqual([]);
			expect(host().querySelector('.missing-pages')).toBeNull();
			component.onImageProgress({ pageIndex: 4, totalPages: 5 });
			expect(progress.markChapterRead).toHaveBeenCalledTimes(1);
			expect(progress.markChapterRead).toHaveBeenCalledWith('c1');
		});
	});

	describe('reader screen', () => {
		const settle = async () => {
			await fixture.whenStable();
			fixture.detectChanges();
		};

		const open = async (overrides: Record<string, unknown> = {}) => {
			vi.spyOn(
				TestBed.inject(UnifiedReadingProgressService),
				'getProgress',
			).mockResolvedValue(undefined);
			vi.spyOn(component as any, 'resolveChapterData').mockResolvedValue({
				id: 'c2',
				title: 'A cidade sob a neve',
				index: 2,
				bookId: 'b1',
				bookTitle: 'A Lâmina do Inverno',
				previous: 'c1',
				next: 'c3',
				totalChapters: 97,
				languageCode: 'pt-BR',
				contentType: 'text',
				contentFormat: 'markdown',
				content: 'palavra '.repeat(1000),
				pages: [],
				...overrides,
			});
			await component.loadChapter('c2');
			await settle();
		};

		const host = (): HTMLElement => fixture.nativeElement;
		const text = (selector: string) =>
			host().querySelector(selector)?.textContent?.replace(/\s+/g, ' ');
		const press = (key: string, init: KeyboardEventInit = {}) => {
			const event = new KeyboardEvent('keydown', {
				key,
				bubbles: true,
				cancelable: true,
				...init,
			});
			document.body.dispatchEvent(event);
			fixture.detectChanges();
			return event;
		};
		const settings = () => TestBed.inject(SettingsService);

		afterEach(() => settings().resetSettings());

		it('should take the place of the site header only while it is open', () => {
			const headerState = TestBed.inject(HeaderStateService);
			expect(headerState.isHiddenSignal()).toBe(true);
			fixture.destroy();
			expect(headerState.isHiddenSignal()).toBe(false);
		});

		it('should follow the page in view, going back included', async () => {
			await open({
				contentType: 'image',
				pages: Array.from({ length: 19 }, (_, i) => ({
					index: i,
					path: `p${i}.jpg`,
				})),
			});
			component.onImageProgress({ pageIndex: 11, totalPages: 19 });
			fixture.detectChanges();
			expect(text('.where')).toContain('Página 12 de 19');

			component.onImageProgress({ pageIndex: 4, totalPages: 19 });
			fixture.detectChanges();
			expect(text('.where')).toContain('Página 5 de 19');
		});

		it('should ignore the last event of the reader of a chapter that closed', async () => {
			await open({ contentType: 'image' });
			component.chapter.set(null);
			component.totalPages.set(0);
			component.currentPage.set(0);
			component.onImageProgress({ pageIndex: 6, totalPages: 12 });
			expect(component.currentPage()).toBe(0);
			expect(component.totalPages()).toBe(0);
		});

		it('should tell how much of a text is read and how long is left', async () => {
			await open();
			component.onTextProgress({
				pageIndex: 1,
				totalPages: 4,
				scrollPercentage: 40,
			});
			fixture.detectChanges();
			expect(text('.where')).toContain('40%');
			expect(text('.where')).toContain('3 min restantes');
		});

		it('should credit who translated the chapter, linking to the groups that have a site', async () => {
			await open({
				scanGroups: [
					{
						id: 'g1',
						name: 'Alfa Scan',
						url: 'https://alfa.example/',
					},
					{ id: 'g2', name: 'Beta Scan', url: null },
				],
			});

			expect(text('.credits')?.trim()).toBe(
				'Tradução: Alfa Scan, Beta Scan',
			);
			const links =
				host().querySelectorAll<HTMLAnchorElement>('.credits a');
			expect(Array.from(links, (link) => link.href)).toEqual([
				'https://alfa.example/',
			]);
		});

		it('should show no credits for a chapter without them', async () => {
			await open({ scanGroups: [] });

			expect(host().querySelector('.credits')).toBeNull();
		});

		it('should change chapters with the arrow keys, but not while typing', async () => {
			await open();
			const next = vi
				.spyOn(component, 'nextPage')
				.mockResolvedValue(undefined);
			const previous = vi
				.spyOn(component, 'previousPage')
				.mockResolvedValue(undefined);

			expect(press('ArrowRight').defaultPrevented).toBe(true);
			press('ArrowLeft');
			expect(next).toHaveBeenCalledTimes(1);
			expect(previous).toHaveBeenCalledTimes(1);

			const field = document.createElement('textarea');
			host().appendChild(field);
			field.dispatchEvent(
				new KeyboardEvent('keydown', {
					key: 'ArrowRight',
					bubbles: true,
				}),
			);
			component.listOpen.set(true);
			press('ArrowRight');
			expect(next).toHaveBeenCalledTimes(1);
		});

		describe('position slider', () => {
			const slider = () =>
				host().querySelector('[role="slider"]') as HTMLElement;
			const value = (name: string) =>
				slider().getAttribute(`aria-value${name}`);
			const pressOnSlider = (
				key: string,
				init: KeyboardEventInit = {},
			) => {
				const event = new KeyboardEvent('keydown', {
					key,
					bubbles: true,
					cancelable: true,
					...init,
				});
				slider().dispatchEvent(event);
				fixture.detectChanges();
				return event;
			};
			const useReader = (name: string) => {
				const reader = {
					scrollToPage: vi.fn(),
					scrollToPercentage: vi.fn(),
				};
				Object.defineProperty(component, name, {
					get: () => reader,
					set: () => {},
				});
				return reader;
			};
			let changeChapter: Mock;

			beforeEach(() => {
				changeChapter = vi
					.spyOn(component as any, 'handleChapterTransition')
					.mockResolvedValue(undefined) as Mock;
			});

			for (const { contentType, name } of [
				{ contentType: 'image', name: 'imageReader' },
				{ contentType: 'document', name: 'documentReader' },
			]) {
				it(`should move by page in a chapter of type ${contentType}`, async () => {
					const reader = useReader(name);
					await open({ contentType });
					(component as any).handlePagedProgress({
						pageIndex: 3,
						totalPages: 10,
					});
					fixture.detectChanges();
					expect(slider().tabIndex).toBe(0);
					expect(value('min')).toBe('1');
					expect(value('max')).toBe('10');
					expect(value('now')).toBe('4');
					expect(value('text')).toBe('Página 4 de 10');

					for (const [key, page] of [
						['ArrowRight', 5],
						['ArrowLeft', 4],
						['ArrowUp', 5],
						['ArrowDown', 4],
						['Home', 1],
						['ArrowLeft', 1],
						['End', 10],
						['ArrowRight', 10],
					] as const) {
						expect(pressOnSlider(key).defaultPrevented, key).toBe(
							true,
						);
						expect(value('now'), key).toBe(`${page}`);
						expect(reader.scrollToPage, key).toHaveBeenCalledWith(
							page - 1,
						);
						reader.scrollToPage.mockClear();
					}
					expect(changeChapter).not.toHaveBeenCalled();
				});
			}

			it('should move by percentage in a text chapter', async () => {
				const reader = useReader('textReader');
				await open();
				component.onTextProgress({
					pageIndex: 1,
					totalPages: 4,
					scrollPercentage: 40.4,
				});
				fixture.detectChanges();
				expect(value('min')).toBe('0');
				expect(value('max')).toBe('100');
				expect(value('now')).toBe('40');
				expect(value('text')).toBe('40%');

				pressOnSlider('ArrowRight');
				expect(reader.scrollToPercentage).toHaveBeenCalledWith(45);
				expect(value('now')).toBe('45');
				pressOnSlider('End');
				expect(reader.scrollToPercentage).toHaveBeenCalledWith(100);
				pressOnSlider('ArrowRight');
				expect(value('now')).toBe('100');
				pressOnSlider('Home');
				expect(reader.scrollToPercentage).toHaveBeenCalledWith(0);
				expect(changeChapter).not.toHaveBeenCalled();
			});

			it('should leave the other keys to the page and to the browser', async () => {
				useReader('textReader');
				await open();
				expect(
					pressOnSlider('ArrowLeft', { altKey: true })
						.defaultPrevented,
				).toBe(false);
				expect(pressOnSlider('Tab').defaultPrevented).toBe(false);
				pressOnSlider('s');
				expect(component.settingsOpen()).toBe(true);
			});
		});

		it('should change the font size only in text chapters', async () => {
			await open();
			const size = settings().getSettings().fontSize ?? 0;
			press('=', { ctrlKey: true });
			expect(settings().getSettings().fontSize).toBe(size + 1);

			component.chapter.update(
				(c) => c && { ...c, contentType: 'image' },
			);
			const browserZoom = press('=', { ctrlKey: true });
			expect(browserZoom.defaultPrevented).toBe(false);
			expect(settings().getSettings().fontSize).toBe(size + 1);
		});

		it('should turn the dyslexia mode on and back off with Alt + D', async () => {
			await open();
			const before = settings().getSettings();
			press('d', { altKey: true, code: 'KeyD' });
			expect(settings().getSettings().dyslexiaMode).toBe(true);
			expect(
				host().querySelector('[data-reading-theme="cream"]'),
			).toBeTruthy();

			press('d', { altKey: true, code: 'KeyD' });
			expect(settings().getSettings().fontFamily).toBe(before.fontFamily);
			expect(host().querySelector('[data-reading-theme]')).toBeNull();
		});

		it('should keep reading themes away from images, and image filters away from text', async () => {
			settings().updateSettings({
				readingTheme: 'sepia',
				grayScale: true,
			});
			await open();
			expect(
				host().querySelector('[data-reading-theme="sepia"]'),
			).toBeTruthy();
			expect(component.filterStyle()).not.toContain('grayscale');

			component.chapter.update(
				(c) => c && { ...c, contentType: 'image' },
			);
			fixture.detectChanges();
			expect(host().querySelector('[data-reading-theme]')).toBeNull();
			expect(component.filterStyle()).toContain('grayscale');
		});

		it('should toggle the bars with a click on the page, but not on a link', async () => {
			await open();
			const click = (target: Element, clientY: number) => {
				target.dispatchEvent(
					new MouseEvent('click', { bubbles: true, clientY }),
				);
				fixture.detectChanges();
			};
			const pages = host().querySelector('.pages') as HTMLElement;
			const middle = window.innerHeight / 2;
			const link = document.createElement('a');
			pages.appendChild(link);

			click(link, middle);
			click(pages, 5);
			expect(host().querySelector('.bars-hidden')).toBeNull();
			click(pages, middle);
			expect(host().querySelector('.bars-hidden')).toBeTruthy();
		});

		it('should offer the next chapter at the end only when there is one', async () => {
			await open();
			expect(text('.chapter-end')).toContain('Fim do capítulo 2');
			expect(text('.chapter-end')).toContain('Próximo capítulo');

			component.chapter.update((c) => c && { ...c, next: undefined });
			fixture.detectChanges();
			expect(text('.chapter-end')).not.toContain('Próximo capítulo');
		});

		it('should say that the chapter is read only to who has an account', async () => {
			const token = TestBed.inject(UserTokenService);
			const signedIn = signal(false);
			Object.defineProperty(token, 'hasValidAccessTokenSignal', {
				value: signedIn,
			});
			vi.spyOn(
				TestBed.inject(UnifiedReadingProgressService),
				'markChapterRead',
			).mockResolvedValue(undefined);
			const readToTheEnd = async () => {
				await (component as any).markCurrentChapterAsRead();
				fixture.detectChanges();
			};

			await open();
			await readToTheEnd();
			expect(host().querySelector('.read-mark')).toBeNull();

			signedIn.set(true);
			(component as any).hasMarkedCurrentChapterRead = false;
			await readToTheEnd();
			expect(text('.read-mark')).toContain('Marcado como lido');
		});

		it('should zoom a PDF within its limits', async () => {
			await open({
				contentType: 'document',
				documentFormat: 'pdf',
				documentPath: '',
			});
			component.changeZoom(25);
			expect(component.pdfZoom()).toBe(125);
			component.changeZoom(500);
			expect(component.pdfZoom()).toBe(150);
			component.changeZoom(-500);
			expect(component.pdfZoom()).toBe(50);
		});

		describe('of an EPUB', () => {
			const documentPath = URL.createObjectURL(new Blob([createEpub()]));
			const openBook = async () => {
				await open({
					contentType: 'document',
					documentFormat: 'epub',
					documentPath,
				});
				for (
					let i = 0;
					i < 100 && !host().querySelector('article');
					i++
				) {
					await new Promise((resolve) => setTimeout(resolve, 20));
					fixture.detectChanges();
				}
			};
			const goToLastSection = () => {
				component.epubReader()?.scrollToPage(5);
				fixture.detectChanges();
			};

			afterAll(() => URL.revokeObjectURL(documentPath));

			it('should show the table of contents instead of the chapters', async () => {
				await openBook();
				expect(text('.bar app-epub-toc')).toContain(
					'3. Sal e ferrugem',
				);
				expect(text('.open-list')).toContain('Prólogo');

				component.listOpen.set(true);
				fixture.detectChanges();
				expect(
					host().querySelector('app-aside app-epub-toc'),
				).toBeTruthy();
				expect(host().querySelector('app-chapter-list')).toBeNull();
			});

			it('should go through its sections before leaving the chapter', async () => {
				await openBook();
				const leave = vi
					.spyOn(component as any, 'handleChapterTransition')
					.mockResolvedValue(undefined) as Mock;

				await component.nextPage();
				await component.nextPage();
				fixture.detectChanges();
				expect(text('article h1')).toBe('3. Sal e ferrugem');
				expect(leave).not.toHaveBeenCalled();

				await component.nextPage();
				expect(leave).toHaveBeenCalledTimes(1);
				expect(leave).toHaveBeenCalledWith('next');
			});

			it('should leave the end of the chapter for the last section', async () => {
				await openBook();
				expect(host().querySelector('.chapter-end')).toBeNull();

				goToLastSection();
				expect(text('.chapter-end')).toContain('Próximo capítulo');
			});

			it('should move through the whole book with the keys of the slider', async () => {
				await openBook();
				host()
					.querySelector('[role="slider"]')
					?.dispatchEvent(
						new KeyboardEvent('keydown', {
							key: 'End',
							bubbles: true,
							cancelable: true,
						}),
					);
				fixture.detectChanges();
				expect(text('article h1')).toBe('3. Sal e ferrugem');
			});

			it('should save the place in the whole book', async () => {
				const save = vi
					.spyOn(
						TestBed.inject(UnifiedReadingProgressService),
						'saveProgress',
					)
					.mockReturnValue(undefined as never);
				await openBook();
				goToLastSection();

				expect(vi.mocked(save).mock.lastCall![2]).toBe(5);
				expect(text('.where')).toContain('83%');
				expect(text('.where')).toContain('neste trecho');
			});

			it('should read like a text, with its themes and settings', async () => {
				settings().updateSettings({ readingTheme: 'sepia' });
				await openBook();
				expect(
					host().querySelector('[data-reading-theme="sepia"]'),
				).toBeTruthy();
				expect(component.getContentType()).toBe('text');
			});
		});
	});
});
