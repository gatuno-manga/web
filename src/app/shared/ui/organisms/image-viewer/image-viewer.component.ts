import { A11yModule } from '@angular/cdk/a11y';
import {
	ChangeDetectionStrategy,
	Component,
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
		'(document:keydown.escape)': 'close.emit()',
	},
})
export class ImageViewerComponent {
	imageUrl = input('');
	imageTitle = input('');
	imageDescription = input('');
	close = output<void>();

	isImageLoaded = signal(false);

	onBackdropClick(event: MouseEvent) {
		if (event.target === event.currentTarget) this.close.emit();
	}
}
