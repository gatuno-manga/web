import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { TagsService } from '@features/books/services/tags.service';
import { Tag } from '@models/tags.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { Observable, of } from 'rxjs';
import type { MockedObject } from 'vitest';
import { TagsComponent } from './tags.component';

const tags = ['Ação', 'Action', 'Drama'].map(
	(name): Tag => ({ id: name, name, description: '' }),
);

describe('TagsComponent', () => {
	let fixture: ComponentFixture<TagsComponent>;
	let service: MockedObject<TagsService>;

	const names = () =>
		Array.from(
			(fixture.nativeElement as HTMLElement).querySelectorAll('.name'),
			(item) => item.textContent,
		);

	beforeEach(() => {
		service = {
			getTags: vi.fn().mockName('TagsService.getTags'),
			mergeTags: vi.fn().mockName('TagsService.mergeTags'),
		} as unknown as MockedObject<TagsService>;
		service.getTags.mockReturnValue(of(tags));
		service.mergeTags.mockReturnValue(of({}));
		TestBed.configureTestingModule({
			imports: [TagsComponent, SharedTestingModule],
			providers: [{ provide: TagsService, useValue: service }],
		});
		fixture = TestBed.createComponent(TagsComponent);
		fixture.detectChanges();
	});

	it('finds a tag typed without its accents', () => {
		fixture.componentInstance.query.set('acao');
		fixture.detectChanges();

		expect(names()).toEqual(['Ação']);
	});

	it('offers the other tags to merge and drops the merged ones', () => {
		const notify = vi.spyOn(TestBed.inject(NotificationService), 'notify');
		fixture.componentInstance.openMerge(tags[0]);

		const { items, merge } = vi.mocked(notify).mock.lastCall![0]
			.componentData as unknown as {
			items: Tag[];
			merge: (ids: string[]) => Observable<unknown>;
		};
		expect(items.map(({ name }) => name)).toEqual(['Action', 'Drama']);

		merge(['Action']).subscribe();
		fixture.detectChanges();

		expect(service.mergeTags).toHaveBeenCalledTimes(1);

		expect(service.mergeTags).toHaveBeenCalledWith('Ação', ['Action']);
		expect(names()).toEqual(['Ação', 'Drama']);
	});
});
