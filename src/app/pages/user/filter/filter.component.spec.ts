import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DownloadService } from '@features/books/services/download.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { of, throwError } from 'rxjs';
import { FilterComponent } from './filter.component';

describe('FilterComponent', () => {
	let fixture: ComponentFixture<FilterComponent>;
	let element: HTMLElement;
	const tags = [
		{ id: 't1', name: 'Ação' },
		{ id: 't2', name: 'Romance' },
		{ id: 't3', name: 'Mistério' },
	];
	const tagsService = {
		getTags: vi.fn().mockName('getTags'),
		excludedTagsSignal: signal<string[]>([]),
		setExcludedTags: vi.fn().mockName('setExcludedTags'),
	};
	const contentService = {
		getContentAllow: vi.fn().mockName('getContentAllow'),
		setContentAllow: vi.fn().mockName('setContentAllow'),
		getSensitiveContent: vi.fn().mockName('getSensitiveContent'),
	};
	const downloadService = { getAllBooks: vi.fn().mockName('getAllBooks') };

	const chips = () =>
		Array.from(element.querySelectorAll<HTMLButtonElement>('.chip'));
	const names = () => chips().map((chip) => chip.textContent?.trim());
	const switches = () =>
		Array.from(
			element.querySelectorAll<HTMLInputElement>('app-switch input'),
		);
	const create = async () => {
		fixture = TestBed.createComponent(FilterComponent);
		element = fixture.nativeElement;
		await fixture.whenStable();
	};

	beforeEach(() => {
		tagsService.getTags.mockReturnValue(of(tags));
		tagsService.excludedTagsSignal.set(['t2']);
		tagsService.setExcludedTags.mockClear();
		contentService.getContentAllow.mockReturnValue(['Gore']);
		contentService.setContentAllow.mockClear();
		contentService.getSensitiveContent.mockReturnValue(
			of([
				{ id: 'c1', name: 'Gore' },
				{ id: 'c2', name: 'Nudez' },
			]),
		);
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				{ provide: TagsService, useValue: tagsService },
				{ provide: SensitiveContentService, useValue: contentService },
				{ provide: DownloadService, useValue: downloadService },
			],
		});
	});

	it('starts with the saved choices', async () => {
		await create();

		expect(names()).toEqual(['Romance', 'Ação', 'Mistério']);
		expect(chips().map((c) => c.getAttribute('aria-pressed'))).toEqual([
			'true',
			'false',
			'false',
		]);
		expect(switches().map((input) => input.checked)).toEqual([true, false]);
	});

	it('saves a tag at once and keeps the chip in place', async () => {
		await create();
		chips()[1].click();
		await fixture.whenStable();

		expect(tagsService.setExcludedTags).toHaveBeenCalledWith(['t2', 't1']);
		expect(names()).toEqual(['Romance', 'Ação', 'Mistério']);
	});

	it('finds a tag without its accents', async () => {
		await create();
		const input = element.querySelector(
			'.search input',
		) as HTMLInputElement;
		input.value = 'acao';
		input.dispatchEvent(new Event('input'));
		await fixture.whenStable();

		expect(names()).toEqual(['Ação']);
	});

	it('saves the sensitive content and asks for its tags with the common ones', async () => {
		await create();
		switches()[1].click();
		await fixture.whenStable();

		expect(
			vi.mocked(contentService.setContentAllow).mock.lastCall![0],
		).toEqual(['Gore', 'Nudez']);
		expect(vi.mocked(tagsService.getTags).mock.lastCall![0]).toEqual({
			sensitiveContent: ['safe', 'Gore', 'Nudez'],
		});
	});

	it('uses the categories of the downloaded books when the API fails', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		contentService.getSensitiveContent.mockReturnValue(
			throwError(() => new Error('offline')),
		);
		downloadService.getAllBooks.mockResolvedValue([
			{ sensitiveContent: [{ id: 'c1', name: 'Gore' }] },
		]);
		await create();

		expect(
			element.querySelector('app-settings-row')?.textContent,
		).toContain('Gore');
		expect(switches().map((input) => input.checked)).toEqual([true]);
	});
});
