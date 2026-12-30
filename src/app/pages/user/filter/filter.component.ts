import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	OnInit,
	signal,
	untracked,
} from '@angular/core';
import { DownloadService } from '@features/books/services/download.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { TagsService } from '@features/books/services/tags.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsRowComponent } from '@features/user/components/settings-row/settings-row.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { normalizeText } from '@features/user/utils/normalize-text';
import { SensitiveContentResponse } from '@models/book.models';
import { Tag } from '@models/tags.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { firstValueFrom } from 'rxjs';

const SAFE_CONTENT = 'safe';
const MAX_VISIBLE_TAGS = 100;

@Component({
	selector: 'app-filter',
	standalone: true,
	imports: [
		IconsComponent,
		SettingsPageComponent,
		SettingsRowComponent,
		SettingsSectionComponent,
		SwitchComponent,
	],
	templateUrl: './filter.component.html',
	styleUrl: './filter.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilterComponent implements OnInit {
	private readonly sensitiveContentService = inject(SensitiveContentService);
	private readonly downloadService = inject(DownloadService);
	private readonly tagsService = inject(TagsService);

	isListView = input<boolean>(false);

	sensitiveContentList = signal<SensitiveContentResponse[]>([
		{ id: '1', name: SAFE_CONTENT },
	]);
	allowContentIds = signal<string[]>([]);
	private isInitialized = signal<boolean>(false);
	private initialAllowedNames: string[] = [];

	tagsList = signal<Tag[]>([]);
	selectedTags = signal<string[]>([]);

	isLoading = signal<boolean>(false);
	areTagsLoading = signal<boolean>(true);
	tagSearchQuery = signal<string>('');

	private readonly matchingTags = computed(() => {
		const query = normalizeText(this.tagSearchQuery().trim());
		const tags = this.tagsList().filter((tag) =>
			normalizeText(tag.name).includes(query),
		);
		// Untracked: a chip that moves when it is clicked leaves the pointer and the focus behind.
		const selected = new Set(untracked(this.selectedTags));
		return [
			...tags.filter((tag) => selected.has(tag.id)),
			...tags.filter((tag) => !selected.has(tag.id)),
		];
	});
	readonly visibleTags = computed(() =>
		this.matchingTags().slice(0, MAX_VISIBLE_TAGS),
	);
	readonly hiddenTagsCount = computed(
		() => this.matchingTags().length - this.visibleTags().length,
	);

	/** Books without sensitive content always appear, so this one is not a choice. */
	readonly visibleSensitiveContent = computed(() =>
		this.sensitiveContentList().filter((c) => c.name !== SAFE_CONTENT),
	);

	ngOnInit() {
		this.initialAllowedNames =
			this.sensitiveContentService.getContentAllow();
		this.selectedTags.set(this.tagsService.excludedTagsSignal());
		this.loadSensitiveContent();
		this.loadTags();
	}

	constructor() {
		effect(() => {
			if (!this.isInitialized()) return;

			const ids = this.allowContentIds();
			const names = this.sensitiveContentList()
				.filter((c) => ids.includes(c.id))
				.map((c) => c.name);

			// Sincroniza globalmente com o serviço usando os nomes
			this.sensitiveContentService.setContentAllow(names);

			// Recarrega as tags baseadas no novo conteúdo permitido
			this.loadTags(names);
		});

		effect(() => {
			const excluded = this.selectedTags();
			this.tagsService.setExcludedTags(excluded);
		});
	}

	toggleTag(id: string): void {
		this.selectedTags.update((ids) =>
			ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
		);
	}

	setContentAllowed(id: string, allowed: boolean): void {
		this.allowContentIds.update((ids) =>
			allowed ? [...ids, id] : ids.filter((i) => i !== id),
		);
	}

	async loadTags(allowedNames?: string[]) {
		const names =
			allowedNames || this.sensitiveContentService.getContentAllow();
		// Without "safe" the API answers only with the tags of the sensitive books.
		const sensitiveContent = names.length
			? [SAFE_CONTENT, ...names]
			: names;
		try {
			const tags = await firstValueFrom(
				this.tagsService.getTags({ sensitiveContent }),
			);
			this.tagsList.set(tags);
		} catch (err) {
			console.error('Error loading tags', err);
		} finally {
			this.areTagsLoading.set(false);
		}
	}

	private mapNamesToIds() {
		const ids = this.sensitiveContentList()
			.filter((c) => this.initialAllowedNames.includes(c.name))
			.map((c) => c.id);

		this.allowContentIds.set(ids);
		this.isInitialized.set(true);
	}

	async loadSensitiveContent() {
		this.isLoading.set(true);
		try {
			const list = await firstValueFrom(
				this.sensitiveContentService.getSensitiveContent(),
			);
			this.sensitiveContentList.update((current) => [
				...current,
				...list,
			]);
			this.mapNamesToIds();
		} catch (_err) {
			try {
				const offlineBooks = await this.downloadService.getAllBooks();
				const contentMap = new Map<string, SensitiveContentResponse>();

				for (const book of offlineBooks) {
					if (book.sensitiveContent) {
						for (const sc of book.sensitiveContent) {
							contentMap.set(sc.id, sc);
						}
					}
				}

				const offlineList = Array.from(contentMap.values());
				this.sensitiveContentList.update((current) => [
					...current,
					...offlineList,
				]);
			} catch (e) {
				console.error('Error loading offline sensitive content', e);
			} finally {
				this.mapNamesToIds();
			}
		} finally {
			this.isLoading.set(false);
		}
	}
}
