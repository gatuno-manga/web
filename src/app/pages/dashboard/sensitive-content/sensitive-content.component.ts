import {
	CdkDrag,
	CdkDragDrop,
	CdkDragHandle,
	CdkDropList,
	moveItemInArray,
} from '@angular/cdk/drag-drop';
import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	effect,
	inject,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core';
import {
	NonNullableFormBuilder,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { NotificationSeverity } from '@core/services/notification/notification-strategy.interface';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { LoadErrorComponent } from '@features/dashboard/components/load-error/load-error.component';
import { MergeDialogComponent } from '@features/dashboard/components/merge-dialog/merge-dialog.component';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { normalizeText } from '@features/user/utils/normalize-text';
import { SensitiveContentResponse } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { finalize, Observable, tap } from 'rxjs';

@Component({
	selector: 'app-sensitive-content',
	imports: [
		ButtonComponent,
		CdkDrag,
		CdkDragHandle,
		CdkDropList,
		IconsComponent,
		LoadErrorComponent,
		NgTemplateOutlet,
		ReactiveFormsModule,
		SettingsPageComponent,
		TextInputComponent,
	],
	templateUrl: './sensitive-content.component.html',
	styleUrl: './sensitive-content.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SensitiveContentComponent {
	private readonly sensitiveContentService = inject(SensitiveContentService);
	private readonly notificationService = inject(NotificationService);
	private readonly modalService = inject(ModalNotificationService);
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

	/** From the heaviest to the lightest: position 1 has the highest weight. */
	readonly categories = signal<SensitiveContentResponse[] | undefined>(
		undefined,
	);
	readonly loadFailed = signal(false);
	readonly saving = signal(false);

	readonly query = signal('');
	readonly results = computed(() => {
		const query = normalizeText(this.query().trim());
		return this.categories()
			?.map((category, index) => ({ category, position: index + 1 }))
			.filter(({ category }) =>
				normalizeText(category.name).includes(query),
			);
	});

	/** The category in the form: null when it is closed, 'new' to create one. */
	readonly editing = signal<string | null>(null);
	readonly form = inject(NonNullableFormBuilder).group({
		name: ['', Validators.required],
		position: '',
	});
	private readonly nameField = viewChild<TextInputComponent>('nameField');

	constructor() {
		effect(() => this.focusName());
		if (isPlatformBrowser(inject(PLATFORM_ID))) this.load();
	}

	load(): void {
		this.loadFailed.set(false);
		this.sensitiveContentService.fetchSensitiveContent().subscribe({
			next: (categories) =>
				this.categories.set(
					categories.sort(
						(a, b) => (b.weight ?? 0) - (a.weight ?? 0),
					),
				),
			error: () => this.loadFailed.set(true),
		});
	}

	startCreate(): void {
		if (this.editing() === 'new') {
			this.focusName();
			return;
		}
		this.openForm('new', { name: '', position: '' });
	}

	startEdit({ id, name }: SensitiveContentResponse, position: number): void {
		this.openForm(id, { name, position: String(position) });
	}

	closeForm(): void {
		const editing = this.editing();
		this.editing.set(null);
		// The button that opened the form is only back after the render.
		setTimeout(() =>
			this.host.nativeElement
				.querySelector<HTMLElement>(`[data-opens="${editing}"] button`)
				?.focus(),
		);
	}

	save(): void {
		const name = this.form.controls.name.value.trim();
		this.form.controls.name.setValue(name);
		if (!name) {
			this.form.markAllAsTouched();
			return;
		}

		const editing = this.editing();
		if (editing === 'new') this.create(name);
		else if (editing) this.update(editing, name);
	}

	reorder(event: CdkDragDrop<unknown>): void {
		const categories = this.categories();
		if (!categories || event.previousIndex === event.currentIndex) return;

		const moved = [...categories];
		moveItemInArray(moved, event.previousIndex, event.currentIndex);
		this.saveList(moved);
	}

	openDelete({ id, name }: SensitiveContentResponse): void {
		this.modalService.show(
			`Excluir “${name}”?`,
			'A categoria sai da lista de conteúdos sensíveis. Não dá para desfazer.',
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Excluir',
					type: 'danger',
					callback: () =>
						this.send(
							this.sensitiveContentService.deleteSensitiveContent(
								id,
							),
							() => this.remove([id]),
						),
				},
			],
		);
	}

	openMerge(target: SensitiveContentResponse): void {
		this.notificationService.notify({
			message: '',
			level: 'custom',
			severity: NotificationSeverity.CRITICAL,
			component: MergeDialogComponent,
			componentData: {
				target,
				items: this.categories()?.filter(({ id }) => id !== target.id),
				singular: 'categoria',
				plural: 'categorias',
				merge: (ids: string[]) =>
					this.sensitiveContentService
						.mergeSensitiveContent(target.id, ids)
						.pipe(
							tap(() => {
								this.remove(ids);
								this.notificationService.success(
									`Categorias mescladas em “${target.name}”.`,
								);
							}),
						),
				close: () => this.notificationService.dismissModal(),
			},
			closeButton: false,
		});
	}

	private focusName(): void {
		this.nameField()?.inputRef()?.nativeElement.focus();
	}

	private openForm(
		editing: string,
		value: { name: string; position: string },
	): void {
		this.form.reset(value);
		this.editing.set(editing);
	}

	private create(name: string): void {
		const categories = this.categories() ?? [];
		const weight = (categories[0]?.weight ?? 0) + 1;
		this.send(
			this.sensitiveContentService.createSensitiveContent(name, weight),
			(created) => {
				// The API answers with the category that already has this name.
				const existing = categories.find(({ id }) => id === created.id);
				if (existing) {
					this.notificationService.info(
						`“${name}” já existe em “${existing.name}”.`,
					);
					return;
				}
				this.categories.set([created, ...categories]);
				this.closeForm();
			},
		);
	}

	private update(id: string, name: string): void {
		const categories = this.categories() ?? [];
		const from = categories.findIndex((category) => category.id === id);
		const position = Math.round(Number(this.form.controls.position.value));
		const to =
			Math.min(Math.max(position || from + 1, 1), categories.length) - 1;

		const updated = categories.map((category) =>
			category.id === id ? { ...category, name } : category,
		);
		moveItemInArray(updated, from, to);
		this.saveList(updated, () => this.closeForm());
	}

	/**
	 * Sends only the categories that changed. Without `saved`, the new list shows
	 * at once: a dropped row has to stay where it was dropped.
	 */
	private saveList(
		list: SensitiveContentResponse[],
		saved?: () => void,
	): void {
		const before = this.categories() ?? [];
		const moved = list.some(({ id }, index) => id !== before[index].id);
		const categories = list.map((category, index) =>
			moved ? { ...category, weight: list.length - index } : category,
		);
		const changed = categories.filter(({ id, name, weight }) => {
			const old = before.find((category) => category.id === id);
			return old?.name !== name || old?.weight !== weight;
		});
		if (!changed.length) {
			saved?.();
			return;
		}

		if (!saved) this.categories.set(categories);
		this.send(
			this.sensitiveContentService.updateSensitiveContentBatch(
				changed.map(({ id, name, weight }) => ({ id, name, weight })),
			),
			() => {
				this.categories.set(categories);
				saved?.();
			},
			// The API saves one by one, so part of the list may have changed.
			() => this.load(),
		);
	}

	private remove(ids: string[]): void {
		this.categories.update((categories) =>
			categories?.filter(({ id }) => !ids.includes(id)),
		);
	}

	private send<T>(
		request: Observable<T>,
		done: (response: T) => void,
		failed?: () => void,
	): void {
		if (this.saving()) return;

		this.saving.set(true);
		request.pipe(finalize(() => this.saving.set(false))).subscribe({
			next: done,
			error: () => {
				this.notificationService.error(
					'Não foi possível salvar. Tente de novo.',
				);
				failed?.();
			},
		});
	}
}
