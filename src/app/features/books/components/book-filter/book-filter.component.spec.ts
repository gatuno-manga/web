import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { TypeBook } from '@models/book.models';
import { of } from 'rxjs';
import type { Mock, MockedObject } from 'vitest';
import { BookFilterComponent } from './book-filter.component';

describe('BookFilterComponent', () => {
	let component: BookFilterComponent;
	let fixture: ComponentFixture<BookFilterComponent>;
	let _tagsServiceSpy: MockedObject<TagsService>;
	let _sensitiveContentServiceSpy: MockedObject<SensitiveContentService>;

	beforeEach(async () => {
		const tagsSpy = {
			getTags: vi.fn().mockName('TagsService.getTags'),
			excludedTagsSignal: signal([]),
		};

		const sensitiveSpy = {
			getSensitiveContent: vi
				.fn()
				.mockName('SensitiveContentService.getSensitiveContent'),
			getContentAllow: vi
				.fn()
				.mockName('SensitiveContentService.getContentAllow'),
			allowContentSignal: signal([]),
		};

		const notificationSpy = {
			notify: vi.fn().mockName('NotificationService.notify'),
		};
		const modalSpy = {
			close: vi.fn().mockName('ModalNotificationService.close'),
		};

		tagsSpy.getTags.mockReturnValue(of([]));
		sensitiveSpy.getSensitiveContent.mockReturnValue(of([]));
		sensitiveSpy.getContentAllow.mockReturnValue([]);

		await TestBed.configureTestingModule({
			imports: [BookFilterComponent],
			providers: [
				{ provide: TagsService, useValue: tagsSpy },
				{ provide: SensitiveContentService, useValue: sensitiveSpy },
				{ provide: NotificationService, useValue: notificationSpy },
				{ provide: ModalNotificationService, useValue: modalSpy },
			],
		}).compileComponents();

		fixture = TestBed.createComponent(BookFilterComponent);
		component = fixture.componentInstance;
		_tagsServiceSpy = TestBed.inject(
			TagsService,
		) as MockedObject<TagsService>;
		_sensitiveContentServiceSpy = TestBed.inject(
			SensitiveContentService,
		) as MockedObject<SensitiveContentService>;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('names the advanced filters button and tells whether they are open', () => {
		const element = fixture.nativeElement as HTMLElement;
		const toggle = element.querySelector<HTMLButtonElement>(
			'[aria-label="Filtros avançados"]',
		);
		expect(toggle?.getAttribute('aria-expanded')).toBe('false');

		toggle?.click();
		fixture.detectChanges();

		expect(toggle?.getAttribute('aria-expanded')).toBe('true');
		expect(element.querySelector('#advanced-filters')).not.toBeNull();
	});

	describe('closing the advanced filters', () => {
		let emitted: Mock;

		beforeEach(() => {
			emitted = vi.fn().mockName('filtersChange');
			component.filtersChange.subscribe(emitted);
			component.toggleAdvancedFilters();
		});

		it('leaves the list alone when nothing was chosen', () => {
			component.toggleAdvancedFilters();

			expect(emitted).not.toHaveBeenCalled();
		});

		it('applies what was chosen, without adding filters nobody picked', () => {
			component.toggleType(TypeBook.MANGA);
			component.toggleAdvancedFilters();

			expect(emitted).toHaveBeenCalledTimes(1);
			const filters = emitted.mock.calls[0][0];
			expect(filters.type).toEqual([TypeBook.MANGA]);
			expect(filters.sensitiveContent).toBeUndefined();
		});

		it('does not apply again what the button already applied', () => {
			component.toggleType(TypeBook.MANGA);
			component.applyFilters();
			component.toggleAdvancedFilters();

			expect(emitted).toHaveBeenCalledTimes(1);
		});
	});

	it('keeps the random book within the content the reader allows', () => {
		const emitted = vi.fn().mockName('filtersChange');
		component.filtersChange.subscribe(emitted);

		component.goToRandomBook();

		expect(emitted).toHaveBeenCalledWith(
			expect.objectContaining({
				random: true,
				sensitiveContent: ['safe'],
			}),
		);
	});

	describe('Sensitive Content Changes', () => {
		it('should refetch tags and cleanup orphans when sensitive content changes', () => {
			// Arrange
			const initialTags = [
				{ id: 'tag1', name: 'Tag 1', description: '' },
				{ id: 'tag2', name: 'Tag 2', description: '' },
			];
			const updatedTags = [
				{ id: 'tag1', name: 'Tag 1', description: '' },
			]; // tag2 is gone

			_tagsServiceSpy.getTags.mockReturnValue(of(initialTags));
			(component as any).fetchTags(); // Initial load

			component.selectedTags.set(['tag1', 'tag2']);
			component.excludedTags.set(['tag2']);

			// Act
			_tagsServiceSpy.getTags.mockReturnValue(of(updatedTags));
			component.onSensitiveContentChange(['new-sensitive-id']);

			// Assert
			expect(_tagsServiceSpy.getTags).toHaveBeenCalled();
			expect(component.selectedTags()).toEqual(['tag1']);
			expect(component.excludedTags()).toEqual([]);
			expect(component.availableTags()).toEqual(updatedTags);
		});
	});
});
