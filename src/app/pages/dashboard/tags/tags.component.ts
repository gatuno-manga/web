import { isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';
import { TagsService } from '@features/books/services/tags.service';
import { MergeDialogComponent } from '@features/dashboard/components/merge-dialog/merge-dialog.component';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { normalizeText } from '@features/user/utils/normalize-text';
import { Tag } from '@models/tags.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { tap } from 'rxjs';

@Component({
	selector: 'app-tags',
	imports: [ButtonComponent, IconsComponent, SettingsPageComponent],
	templateUrl: './tags.component.html',
	styleUrl: './tags.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TagsComponent {
	private readonly tagsService = inject(TagsService);
	private readonly notificationService = inject(NotificationService);

	/** Undefined until they load. */
	readonly tags = signal<Tag[] | undefined>(undefined);
	readonly query = signal('');
	readonly results = computed(() => {
		const query = normalizeText(this.query().trim());
		return this.tags()?.filter(({ name }) =>
			normalizeText(name).includes(query),
		);
	});

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

		this.tagsService.getTags().subscribe((tags) => this.tags.set(tags));
	}

	openMerge(target: Tag): void {
		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: MergeDialogComponent,
			componentData: {
				target,
				items: this.tags()?.filter(({ id }) => id !== target.id),
				singular: 'tag',
				plural: 'tags',
				merge: (ids: string[]) =>
					this.tagsService.mergeTags(target.id, ids).pipe(
						tap(() => {
							this.tags.update((tags) =>
								tags?.filter(({ id }) => !ids.includes(id)),
							);
							this.notificationService.success(
								`Tags mescladas em “${target.name}”.`,
							);
						}),
					),
				close: () => this.notificationService.dismissModal(),
			},
			closeButton: false,
		});
	}
}
