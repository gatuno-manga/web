import { Directive, ElementRef, HostListener, inject } from '@angular/core';

@Directive({
	selector: 'img[appImageFallback]',
	standalone: true,
})
export class ImageFallbackDirective {
	private el = inject(ElementRef<HTMLImageElement>);

	// Not `display: none`: a lazy image without a box never loads its next source.
	@HostListener('error')
	onError() {
		this.el.nativeElement.style.visibility = 'hidden';
	}

	@HostListener('load')
	onLoad() {
		this.el.nativeElement.style.visibility = '';
	}
}
