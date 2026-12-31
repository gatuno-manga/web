import { HttpClient, provideHttpClient } from '@angular/common/http';
import {
	HttpTestingController,
	provideHttpClientTesting,
} from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { BookBasic, Chapter } from '@models/book.models';
import { DownloadProgress, OfflineChapter } from '@models/offline.models';
import { firstValueFrom, of, switchMap, throwError } from 'rxjs';
import { BookDeletedError, DownloadService } from './download.service';

describe('DownloadService', () => {
	let service: DownloadService;

	const download = async (
		tab: DownloadService,
		book: BookBasic,
		chapter: Chapter,
	) => (await tab.startBookDownload(book.id))(book, chapter);

	const chapter = (id: string, bookId: string): OfflineChapter => ({
		id,
		bookId,
		title: id,
		index: 1,
		downloadedAt: new Date(),
		contentType: 'image',
		pages: [new Blob(['page'])],
	});

	const progress = (
		chapterId: string,
		bookId: string,
		current: number,
	): DownloadProgress => ({
		chapterId,
		bookId,
		total: 10,
		current,
		status: 'downloading',
	});

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		service = TestBed.inject(DownloadService);
	});

	it('should hold site updates while a saved book is being erased', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		let heldWhileErasing = false;
		const erase = IDBObjectStore.prototype.delete;
		spyOn(IDBObjectStore.prototype, 'delete').and.callFake(function (
			this: IDBObjectStore,
			key,
		) {
			heldWhileErasing = ongoingWork.isWorking();
			return erase.call(this, key);
		});

		await service.deleteBook('spec-book-1');

		expect(heldWhileErasing).toBeTrue();
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should hold site updates until a page reaches the device', () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		const clicked = spyOn(HTMLAnchorElement.prototype, 'click');

		service.saveToDevice('/pages/1.webp', '1.webp');
		expect(ongoingWork.isWorking()).toBeTrue();

		TestBed.inject(HttpTestingController)
			.expectOne((request) => request.url.endsWith('/pages/1.webp'))
			.flush(new Blob(['page']));
		expect(clicked).toHaveBeenCalled();
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	it('should hold site updates until a page from another domain reaches the device', async () => {
		const ongoingWork = TestBed.inject(OngoingWorkService);
		spyOn(console, 'error');
		spyOn(window, 'fetch').and.rejectWith(new Error('sem rede'));

		service.saveToDevice('https://cdn.test/1.webp', '1.webp');
		expect(ongoingWork.isWorking()).toBeTrue();

		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBeFalse();
	});

	describe('isBookDownloaded', () => {
		beforeEach(async () => {
			const db = await (service as any).dbPromise;
			await db.put('chapters', chapter('spec-ch-1', 'spec-book-1'));
		});

		afterEach(async () => {
			const db = await (service as any).dbPromise;
			await db.delete('chapters', 'spec-ch-1');
			db.close();
		});

		it('should be true only for books with a stored chapter', async () => {
			expect(await service.isBookDownloaded('spec-book-1')).toBeTrue();
			expect(await service.isBookDownloaded('spec-book-2')).toBeFalse();
		});

		it('should not read the stored chapters, whose blobs can weigh hundreds of MB', async () => {
			const readsAll = spyOn(
				IDBIndex.prototype,
				'getAll',
			).and.callThrough();

			await service.isBookDownloaded('spec-book-1');

			expect(readsAll).not.toHaveBeenCalled();
		});
	});

	describe('isBookDownloaded cache', () => {
		const open: DownloadService[] = [];
		const otherTab = () => {
			const tab = TestBed.runInInjectionContext(
				() =>
					new DownloadService(
						TestBed.inject(HttpClient),
						TestBed.inject(PLATFORM_ID),
					),
			);
			open.push(tab);
			return tab;
		};
		const textChapter = {
			id: 'spec-ch-cache',
			contentType: 'text',
			content: 'Era uma vez',
		} as Chapter;
		const book = { id: 'spec-book-cache' } as BookBasic;
		const save = async (tab = service) => {
			const db = await (tab as any).dbPromise;
			await db.put('books', { id: book.id });
			await download(tab, book, textChapter);
		};

		beforeEach(() => open.push(service));

		afterEach(async () => {
			const db = await (service as any).dbPromise;
			await db.delete('chapters', textChapter.id);
			await db.delete('books', book.id);
			for (const tab of open.splice(0)) {
				(await (tab as any).dbPromise).close();
			}
		});

		it('should read the database once for a whole grid', async () => {
			await (service as any).dbPromise;
			const reads = spyOn(
				IDBDatabase.prototype,
				'transaction',
			).and.callThrough();

			await Promise.all(
				Array.from({ length: 50 }, (_, index) =>
					service.isBookDownloaded(`spec-book-${index}`),
				),
			);

			expect(reads).toHaveBeenCalledTimes(1);
		});

		it('should notice a download and the deletion of the chapter or the book', async () => {
			expect(await service.isBookDownloaded(book.id)).toBeFalse();
			await save();
			expect(await service.isBookDownloaded(book.id)).toBeTrue();

			await service.deleteChapter(textChapter.id);
			expect(await service.isBookDownloaded(book.id)).toBeFalse();

			await save();
			expect(await service.isBookDownloaded(book.id)).toBeTrue();
			await service.deleteBook(book.id);
			expect(await service.isBookDownloaded(book.id)).toBeFalse();
		});

		it('should notice what another tab downloads and deletes', async () => {
			const tab = otherTab();
			const seen = async (expected: boolean) => {
				for (let attempt = 0; attempt < 50; attempt++) {
					if ((await service.isBookDownloaded(book.id)) === expected)
						return true;
					await new Promise((resolve) => setTimeout(resolve, 10));
				}
				return false;
			};
			expect(await service.isBookDownloaded(book.id)).toBeFalse();

			await save(tab);
			expect(await seen(true)).toBeTrue();

			await tab.deleteBook(book.id);
			expect(await seen(false)).toBeTrue();
		});

		it('should announce a deleted book, here and in the other tabs, once it is gone', async () => {
			const tab = otherTab();
			await save();
			const announced = [service, tab].map((each) =>
				firstValueFrom(
					each.bookDeleted$.pipe(
						switchMap(async (id) => [
							id,
							(await each.getChaptersByBook(id)).length,
						]),
					),
				),
			);

			await service.deleteBook(book.id);

			expect(await Promise.all(announced)).toEqual([
				[book.id, 0],
				[book.id, 0],
			]);
		});

		it('should stop a run whose book another tab deletes and downloads again', async () => {
			const tab = otherTab();
			const db = await (service as any).dbPromise;
			await db.put('books', { id: book.id });
			const run = await service.startBookDownload(book.id);
			// Created last, so it hears each message after the service does.
			const listener = new BroadcastChannel('gatuno-offline-chapters');
			const heard = new Promise((resolve) => {
				listener.onmessage = resolve;
			});

			await tab.deleteBook(book.id);
			await save(tab);
			await heard;
			listener.close();

			await expectAsync(
				run(book, { ...textChapter, id: 'spec-ch-old' }),
			).toBeRejectedWithError(BookDeletedError);
			await service.deleteBook(book.id);
		});

		it('should still notice other tabs in browsers without BroadcastChannel', async () => {
			const native = window.BroadcastChannel;
			(window as any).BroadcastChannel = undefined;
			let tab: DownloadService;
			try {
				tab = otherTab();
			} finally {
				window.BroadcastChannel = native;
			}
			expect(await tab.isBookDownloaded(book.id)).toBeFalse();

			await save();
			expect(await tab.isBookDownloaded(book.id)).toBeTrue();

			await tab.deleteBook(book.id);
			expect(await tab.isBookDownloaded(book.id)).toBeFalse();
		});

		it('should read again after a failed read', async () => {
			await (service as any).dbPromise;
			const reads = spyOn(
				IDBDatabase.prototype,
				'transaction',
			).and.throwError('leitura falhou');
			await expectAsync(service.isBookDownloaded(book.id)).toBeRejected();

			reads.and.callThrough();
			expect(await service.isBookDownloaded(book.id)).toBeFalse();
		});
	});

	describe('downloadChapter', () => {
		const book = {
			id: 'spec-book-dl',
			title: 'Livro',
			cover: 'https://cdn.test/cover.webp',
			totalChapters: 1,
		} as BookBasic;
		const remote = (data: Partial<Chapter> = {}) =>
			({
				id: 'spec-ch-dl',
				bookId: book.id,
				title: 'Capítulo',
				index: 1,
				contentType: 'image',
				pages: [0, 1, 2, 3, 4].map((index) => ({
					index: String(index),
					path: `https://cdn.test/${index}.webp`,
				})),
				...data,
			}) as Chapter;
		const saveBook = async () => {
			const db = await (service as any).dbPromise;
			await db.put('books', { ...book });
		};
		const stored = async () => {
			const saved = await service.getChapter('spec-ch-dl');
			return (
				saved && {
					status: saved.status,
					missingPages: saved.missingPages,
					pages: await Promise.all(
						saved.pages.map((page) => page.text()),
					),
				}
			);
		};
		let unreachable: string[];
		let held: Promise<void> | undefined;
		let fetchPage: jasmine.Spy;
		const requested = () =>
			fetchPage.calls.allArgs().map(([url]) => String(url));

		beforeEach(() => {
			spyOn(console, 'warn');
			spyOn(console, 'error');
			unreachable = [];
			held = undefined;
			fetchPage = spyOn(window, 'fetch').and.callFake(async (url) => {
				const name = String(url).split('/').at(-1) ?? '';
				const fails = unreachable.includes(name);
				await held;
				if (fails) throw new Error('sem rede');
				return new Response(name);
			});
		});

		afterEach(async () => {
			const db = await (service as any).dbPromise;
			await db.delete('chapters', 'spec-ch-dl');
			await db.delete('books', book.id);
			db.close();
		});

		it('should not pass off a chapter with missing pages as downloaded', async () => {
			unreachable = ['1.webp', '3.webp'];

			expect(await download(service, book, remote())).toBeFalse();

			expect(await stored()).toEqual({
				status: 'partial',
				missingPages: [1, 3],
				pages: ['0.webp', '2.webp', '4.webp'],
			});
			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeFalse();
			const progress = await firstValueFrom(service.downloadProgress$);
			expect(progress.get('spec-ch-dl')?.status).toBe('error');
		});

		it('should fetch only the missing pages when resuming, whatever the order the API sends', async () => {
			unreachable = ['1.webp', '3.webp'];
			await download(service, book, remote());
			unreachable = [];
			fetchPage.calls.reset();

			const shuffled = remote({ pages: [...remote().pages].reverse() });
			expect(await download(service, book, shuffled)).toBeTrue();

			expect(requested().sort()).toEqual([
				'https://cdn.test/1.webp',
				'https://cdn.test/3.webp',
			]);
			expect(await stored()).toEqual({
				status: 'completed',
				missingPages: undefined,
				pages: ['0.webp', '1.webp', '2.webp', '3.webp', '4.webp'],
			});
			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeTrue();
		});

		it('should let the reader delete a book with only a partial chapter, but not read it', async () => {
			unreachable = ['1.webp'];
			await download(service, book, remote());
			expect(await service.hasSavedChapters(book.id)).toBeTrue();
			expect(await service.isBookDownloaded(book.id)).toBeFalse();

			unreachable = [];
			await download(service, book, remote());
			expect(await service.isBookDownloaded(book.id)).toBeTrue();
		});

		it('should count a book as downloaded when one chapter is complete and another partial', async () => {
			unreachable = ['1.webp'];
			await download(service, book, remote());
			const db = await (service as any).dbPromise;
			await db.put('chapters', chapter('spec-ch-whole', book.id));

			expect(await service.isBookDownloaded(book.id)).toBeTrue();
			await service.deleteChapter('spec-ch-whole');
			expect(await service.isBookDownloaded(book.id)).toBeFalse();
		});

		it('should start over when the chapter has another number of pages now', async () => {
			unreachable = ['1.webp'];
			await download(service, book, remote());
			unreachable = [];
			fetchPage.calls.reset();

			await download(
				service,
				book,
				remote({ pages: remote().pages.slice(0, 3) }),
			);

			expect(requested().length).toBe(3);
			expect((await stored())?.pages.length).toBe(3);
		});

		describe('when the pages have other addresses at the next download', () => {
			const stored36 = (name: string) =>
				`019a0000-0000-7000-8000-${name.padStart(12, '0')}`;
			const at = (address: (index: number) => string) =>
				remote({
					pages: [0, 1, 2].map((index) => ({
						index: String(index),
						path: address(index),
					})),
				});
			const processing = at(
				(i) =>
					`https://cdn.test/processing/0a/${stored36(`a${i}`)}.jpg`,
			);
			const processed = at(
				(i) => `https://cdn.test/books/0a/${stored36(`a${i}`)}.webp`,
			);
			const replaced = at(
				(i) => `https://cdn.test/books/0b/${stored36(`b${i}`)}.webp`,
			);
			const files = (chapter: Chapter, positions = [0, 1, 2]) =>
				positions.map((i) => chapter.pages[i].path.split('/').at(-1));

			const savePartial = async (chapter: Chapter) => {
				unreachable = files(chapter, [1]) as string[];
				expect(await download(service, book, chapter)).toBeFalse();
				unreachable = [];
				fetchPage.calls.reset();
			};

			it('should keep the pages that the server only finished processing', async () => {
				await savePartial(processing);

				expect(await download(service, book, processed)).toBeTrue();
				expect(requested()).toEqual([processed.pages[1].path]);
			});

			it('should not mix the pages of a chapter replaced by another with as many pages', async () => {
				await savePartial(processed);

				expect(await download(service, book, replaced)).toBeTrue();
				expect((await stored())?.pages).toEqual(
					files(replaced) as string[],
				);
			});

			it('should not take for the same page files that only share the name', async () => {
				await savePartial(at((i) => `https://old.test/${i}.webp`));

				const moved = at((i) => `https://new.test/${i}.webp`);
				expect(await download(service, book, moved)).toBeTrue();
				expect(requested().length).toBe(3);
			});

			it('should not mix them either when both downloads run at once and end partial', async () => {
				await saveBook();
				fetchPage.calls.reset();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				unreachable = files(processed, [1]) as string[];
				const slow = download(service, book, processed);
				while (fetchPage.calls.count() < 3) {
					await new Promise((resolve) => setTimeout(resolve));
				}
				held = undefined;
				unreachable = files(replaced, [2]) as string[];
				await download(service, book, replaced);
				release();

				expect(await slow).toBeFalse();
				expect((await stored())?.pages).toEqual(
					files(processed, [0, 2]) as string[],
				);
			});

			it('should download again a partial chapter saved without the addresses', async () => {
				await savePartial(processed);
				const db = await (service as any).dbPromise;
				const { pageKeys, ...old } = await db.get(
					'chapters',
					'spec-ch-dl',
				);
				await db.put('chapters', old);

				expect(await download(service, book, processed)).toBeTrue();
				expect(requested().length).toBe(3);
			});
		});

		describe('when the reader deletes the book meanwhile', () => {
			const deleteWhileDownloading = async (missing: string[]) => {
				await saveBook();
				fetchPage.calls.reset();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				unreachable = missing;
				const running = download(service, book, remote());
				while (fetchPage.calls.count() < 5) {
					await new Promise((resolve) => setTimeout(resolve));
				}
				await service.deleteBook(book.id);
				release();
				held = undefined;
				unreachable = [];
				return running;
			};

			for (const missing of [[], ['1.webp']]) {
				it(`should not store the chapter, with ${missing.length} pages missing`, async () => {
					await expectAsync(
						deleteWhileDownloading(missing),
					).toBeRejectedWithError(BookDeletedError);

					expect(await stored()).toBeUndefined();
					expect(await service.getBook(book.id)).toBeUndefined();
					expect(await service.hasSavedChapters(book.id)).toBeFalse();
				});
			}

			it('should not bring the book back for the next chapters of the same run', async () => {
				const saveChapter = await service.startBookDownload(book.id);
				await saveChapter(book, remote({ id: 'spec-ch-whole' }));
				await service.deleteBook(book.id);

				await expectAsync(
					saveChapter(book, remote()),
				).toBeRejectedWithError(BookDeletedError);
				expect(await service.getBook(book.id)).toBeUndefined();
			});

			it('should not bring back a book deleted before the first chapter arrives', async () => {
				await saveBook();
				const saveChapter = await service.startBookDownload(book.id);
				await service.deleteBook(book.id);

				await expectAsync(
					saveChapter(book, remote()),
				).toBeRejectedWithError(BookDeletedError);
				expect(await service.getBook(book.id)).toBeUndefined();
			});

			const text = (id: string) =>
				remote({ id, contentType: 'text', content: id });
			const storedIds = async () =>
				(await service.getChaptersByBook(book.id)).map(({ id }) => id);
			const until = async (condition: () => boolean) => {
				while (!condition()) {
					await new Promise((resolve) => setTimeout(resolve));
				}
			};

			afterEach(() => service.deleteBook(book.id));

			it('should not resume the old run when the book is downloaded again', async () => {
				const oldRun = await service.startBookDownload(book.id);
				await oldRun(book, text('c1'));

				await service.deleteBook(book.id);
				await download(service, book, text('c9'));

				for (const id of ['c2', 'c9']) {
					await expectAsync(
						oldRun(book, text(id)),
					).toBeRejectedWithError(BookDeletedError);
				}
				expect(await storedIds()).toEqual(['c9']);
			});

			it('should stop every run started before, even one that never saw the book saved', async () => {
				const first = await service.startBookDownload(book.id);
				const second = await service.startBookDownload(book.id);
				await first(book, text('c1'));

				await service.deleteBook(book.id);

				for (const run of [first, second]) {
					await expectAsync(
						run(book, text('c2')),
					).toBeRejectedWithError(BookDeletedError);
				}
				expect(await service.getBook(book.id)).toBeUndefined();
			});

			it('should not create the book when it is deleted while the cover arrives', async () => {
				const slow = await service.startBookDownload(book.id);
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				const running = slow(book, text('c1'));
				await until(() => fetchPage.calls.any());
				await service.deleteBook(book.id);
				release();

				await expectAsync(running).toBeRejectedWithError(
					BookDeletedError,
				);
				expect(await service.getBook(book.id)).toBeUndefined();
			});

			it('should not store a chapter in flight in the book downloaded again', async () => {
				await saveBook();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				const running = download(service, book, remote());
				await until(() => fetchPage.calls.count() === 5);
				held = undefined;

				await service.deleteBook(book.id);
				await download(service, book, text('c9'));
				release();

				await expectAsync(running).toBeRejectedWithError(
					BookDeletedError,
				);
				expect(await storedIds()).toEqual(['c9']);
			});

			it('should leave the new download of the same chapter alone, and its progress', async () => {
				const oldRun = await service.startBookDownload(book.id);
				await oldRun(book, text('c1'));
				fetchPage.calls.reset();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				const running = oldRun(book, remote());
				await until(() => fetchPage.calls.count() === 5);
				held = undefined;

				await service.deleteBook(book.id);
				await download(service, book, remote());
				release();

				await expectAsync(running).toBeRejectedWithError(
					BookDeletedError,
				);
				expect(await storedIds()).toEqual(['spec-ch-dl']);
				const progress = await firstValueFrom(
					service.downloadProgress$,
				);
				expect(progress.get('spec-ch-dl')?.status).toBe('completed');
			});

			it('should accept a run started while the deletion is still running', async () => {
				await download(service, book, text('c1'));

				const deletion = service.deleteBook(book.id);
				const run = service.startBookDownload(book.id);
				await deletion;

				expect(await (await run)(book, text('c2'))).toBeTrue();
				expect(await storedIds()).toEqual(['c2']);
			});

			it('should download it again when asked to', async () => {
				await deleteWhileDownloading([]).catch(() => undefined);

				expect(await download(service, book, remote())).toBeTrue();
				expect((await service.getBook(book.id))?.title).toBe('Livro');
				expect(await service.isBookDownloaded(book.id)).toBeTrue();
			});
		});

		describe('while the same chapter is downloaded elsewhere, as in another tab', () => {
			const finishAfter = async (missing: string, other: string[]) => {
				await saveBook();
				fetchPage.calls.reset();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				unreachable = [missing];
				const slow = download(service, book, remote());
				while (fetchPage.calls.count() < 5) {
					await new Promise((resolve) => setTimeout(resolve));
				}

				held = undefined;
				unreachable = other;
				await download(service, book, remote());
				release();
				return slow;
			};
			const whole = {
				status: 'completed' as const,
				missingPages: undefined,
				pages: ['0.webp', '1.webp', '2.webp', '3.webp', '4.webp'],
			};

			it('should not replace a complete chapter by a partial one', async () => {
				expect(await finishAfter('1.webp', [])).toBeTrue();
				expect(await stored()).toEqual(whole);
			});

			it('should show a chapter as downloaded when only the other download got it', async () => {
				await saveBook();
				let release!: () => void;
				held = new Promise((resolve) => {
					release = resolve;
				});
				unreachable = [0, 1, 2, 3, 4].map((index) => `${index}.webp`);
				const failing = download(service, book, remote());
				while (fetchPage.calls.count() < 5) {
					await new Promise((resolve) => setTimeout(resolve));
				}
				held = undefined;
				unreachable = [];
				await download(service, book, remote());
				release();

				expect(await failing).toBeTrue();
				const progress = await firstValueFrom(
					service.downloadProgress$,
				);
				expect(progress.get('spec-ch-dl')?.status).toBe('completed');
			});

			it('should add up the pages that each download got', async () => {
				expect(await finishAfter('1.webp', ['3.webp'])).toBeTrue();
				expect(await stored()).toEqual(whole);
			});
		});

		it('should show the chapter as failed when the cover cannot be fetched', async () => {
			unreachable = ['cover.webp'];

			await expectAsync(download(service, book, remote())).toBeRejected();

			const progress = await firstValueFrom(service.downloadProgress$);
			expect(progress.get('spec-ch-dl')?.status).toBe('error');
		});

		it('should save nothing when no content was obtained', async () => {
			unreachable = [0, 1, 2, 3, 4].map((index) => `${index}.webp`);
			const empty = [
				remote(),
				remote({ pages: [] }),
				remote({ contentType: 'text', content: undefined }),
				remote({ contentType: 'document', documentPath: undefined }),
			];

			for (const chapter of empty) {
				await expectAsync(
					download(service, book, chapter),
				).toBeRejected();
				expect(await stored()).toBeUndefined();
			}
		});

		it('should save an EPUB whole or not at all, because it is one file', async () => {
			const epub = remote({
				contentType: 'document',
				documentFormat: 'epub',
				documentPath: 'https://files.example.com/book.epub',
				pages: [],
			});
			const file = new Blob(['epub']);
			spyOn(TestBed.inject(HttpClient), 'get').and.returnValues(
				throwError(() => new Error('sem rede')),
				of(file) as any,
			);

			await expectAsync(download(service, book, epub)).toBeRejected();
			expect(await service.getChapter('spec-ch-dl')).toBeUndefined();

			expect(await download(service, book, epub)).toBeTrue();
			const saved = await service.getChapter('spec-ch-dl');
			expect(saved?.status).toBe('completed');
			expect(saved?.documentFormat).toBe('epub');
			expect(saved?.document?.size).toBe(file.size);
		});

		it('should keep chapters saved by older versions, which have no status', async () => {
			const db = await (service as any).dbPromise;
			await db.put('chapters', chapter('spec-ch-dl', book.id));

			expect(await service.isChapterDownloaded('spec-ch-dl')).toBeTrue();
			expect(await download(service, book, remote())).toBeTrue();
			expect(fetchPage).not.toHaveBeenCalled();
			const progress = await firstValueFrom(service.downloadProgress$);
			expect(progress.get('spec-ch-dl')?.status).toBe('completed');
		});
	});

	describe('getBookDownloadProgress', () => {
		const emissionsFor = (bookId: string) => {
			const emissions: DownloadProgress[][] = [];
			service
				.getBookDownloadProgress(bookId)
				.subscribe((value) => emissions.push(value));
			return emissions;
		};
		const tick = (value: DownloadProgress) =>
			(service as any).updateProgress(value.chapterId, value);

		it('should emit nothing to a book while another one is downloading', () => {
			const idleBook = emissionsFor('idle');

			tick(progress('ch-1', 'busy', 1));
			tick(progress('ch-1', 'busy', 2));

			expect(idleBook).toEqual([[]]);
		});

		it('should emit every step of the book that is downloading', () => {
			const busyBook = emissionsFor('busy');

			tick(progress('ch-1', 'busy', 1));
			tick(progress('ch-1', 'busy', 2));
			tick(progress('ch-2', 'busy', 1));

			expect(
				busyBook.map((chapters) => chapters.map((c) => c.current)),
			).toEqual([[], [1], [2], [2, 1]]);
		});

		it('should forget a chapter that is deleted, or it would show as downloaded again', async () => {
			const busyBook = emissionsFor('busy');
			tick(progress('ch-1', 'busy', 1));
			tick(progress('ch-2', 'busy', 1));

			await service.deleteChapter('ch-1');

			expect(busyBook.at(-1)?.map((c) => c.chapterId)).toEqual(['ch-2']);
		});

		it('should emit an empty list when the book is deleted', async () => {
			const busyBook = emissionsFor('busy');
			tick(progress('ch-1', 'busy', 1));

			await service.deleteBook('busy');

			expect(busyBook.at(-1)).toEqual([]);
		});
	});
});
