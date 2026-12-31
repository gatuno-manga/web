import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	input,
	OnChanges,
	OnInit,
	SimpleChanges,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProgressListener } from '@core/http/with-upload-progress';
import { Cover } from '@models/book.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';
import { UploadPreviewComponent } from '@ui/molecules/upload-preview/upload-preview.component';

export interface CoverEditSaveEvent {
	id: string;
	title: string;
	file?: File;
	onProgress?: ProgressListener;
	/** Shows the confirmation; the dialog closes when it ends. */
	onSaved?: () => Promise<void>;
}

const CONFIRMATION_MS = 700;

@Component({
	selector: 'app-cover-edit-modal',
	imports: [
		FormsModule,
		ButtonComponent,
		TextInputComponent,
		IconsComponent,
		ImageFallbackDirective,
		UploadPreviewComponent,
	],
	templateUrl: './cover-edit-modal.component.html',
	styleUrl: './cover-edit-modal.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CoverEditModalComponent implements OnInit, OnChanges {
	cover = input.required<Cover>();
	/** The dialog waits for the returned promise, and stays open if nobody closes it. */
	close =
		input.required<(result: CoverEditSaveEvent | null) => Promise<void>>();

	editedTitle = signal<string>('');
	selectedFile = signal<File | null>(null);
	previewUrl = signal<string | null>(null);

	isSaving = signal(false);
	isSaved = signal(false);
	/** From 0 to 1, while a new image is being sent. */
	uploadProgress = signal<number | null>(null);
	saveLabel = computed(() => {
		if (this.isSaved()) return 'Salvo';
		return this.isSaving() ? 'Salvando…' : 'Salvar';
	});

	hasImage = computed(() => !!this.previewUrl());

	private filePreviewUrl: string | null = null;

	constructor() {
		inject(DestroyRef).onDestroy(() => this.releaseFilePreview());
	}

	ngOnInit(): void {
		this.editedTitle.set(this.cover()?.title || '');
		this.previewUrl.set(this.cover()?.url || null);
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['cover'] && this.cover()) {
			this.editedTitle.set(this.cover().title || '');
			this.releaseFilePreview();
			this.previewUrl.set(this.cover().url || null);
			this.selectedFile.set(null);
		}
	}

	onFileSelected(event: Event): void {
		const input = event.target as HTMLInputElement;
		if (input.files && input.files.length > 0) {
			this.selectedFile.set(input.files[0]);
			this.releaseFilePreview();
			this.filePreviewUrl = URL.createObjectURL(input.files[0]);
			this.previewUrl.set(this.filePreviewUrl);
		}
	}

	triggerFileInput(fileInput: HTMLInputElement): void {
		fileInput.click();
	}

	async onSave(): Promise<void> {
		if (this.isSaving()) return;

		const file = this.selectedFile() || undefined;
		this.isSaving.set(true);
		if (file) this.uploadProgress.set(0);
		await this.close()({
			id: this.cover().id,
			title: this.editedTitle(),
			file,
			onProgress: (progress) => this.uploadProgress.set(progress),
			onSaved: () => this.confirmSaved(),
		});
		this.uploadProgress.set(null);
		this.isSaving.set(false);
	}

	private confirmSaved(): Promise<void> {
		this.uploadProgress.set(null);
		this.isSaved.set(true);
		return new Promise((resolve) => setTimeout(resolve, CONFIRMATION_MS));
	}

	onCancel(): void {
		if (this.isSaving()) return;
		this.close()(null);
	}

	private releaseFilePreview(): void {
		if (this.filePreviewUrl) URL.revokeObjectURL(this.filePreviewUrl);
		this.filePreviewUrl = null;
	}
}
