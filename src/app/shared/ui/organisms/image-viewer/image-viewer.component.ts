import { A11yModule } from '@angular/cdk/a11y';
import {
	AfterViewInit,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	inject,
	input,
	output,
	signal,
} from '@angular/core';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';

@Component({
	selector: 'app-image-viewer',
	imports: [A11yModule, IconButtonComponent],
	templateUrl: './image-viewer.component.html',
	styleUrl: './image-viewer.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		popover: 'manual',
		'(document:keydown.escape)': 'close.emit()',
	},
})
export class ImageViewerComponent implements AfterViewInit {
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

	imageUrl = input('');
	imageTitle = input('');
	imageDescription = input('');
	close = output<void>();

	isImageLoaded = signal(false);

	/** A popover, because the page it opens from is stacked under the header. */
	ngAfterViewInit() {
		this.host.nativeElement.showPopover?.();
	}

	onBackdropClick(event: MouseEvent) {
		if (event.target === event.currentTarget) this.close.emit();
	}
}
