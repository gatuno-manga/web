import { CommonModule } from '@angular/common';
import {
	AfterViewInit,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	input,
	OnChanges,
	OnDestroy,
	SimpleChanges,
	ViewChild,
} from '@angular/core';
import { PDFDocumentProxy, PdfViewerModule } from 'ng2-pdf-viewer';

// Sharpness that every page gets, even one so tall that it passes the limit below.
const MIN_PIXEL_RATIO = 1.5;
const MAX_MIN_SCALE = 3;
// The limit pdf.js sets on phones: about 20 MB for each page kept drawn.
const MAX_CANVAS_PIXELS = 5_242_880;

@Component({
	selector: 'app-pdf-page',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [PdfViewerModule, CommonModule],
	template: `
        @if (isProxy(src())) {
            <canvas #pdfCanvas></canvas>
        } @else {
            <pdf-viewer
                [src]="$any(src())"
                [page]="page()"
                [render-text]="false"
                [original-size]="false"
                [fit-to-page]="true"
                [show-all]="false"
                (after-load-complete)="handleLoadComplete($event)"
                (error)="handleError($event)"
            ></pdf-viewer>
        }
    `,
	styles: [
		`
        :host {
            display: block;
            width: 100%;
        }

        pdf-viewer, canvas {
            width: 100%;
            display: block;
        }

        ::ng-deep {
            .ng2-pdf-viewer-container {
                overflow: visible !important;
            }

            .pdfViewer .page {
                margin: 0 auto;
                box-shadow: none;
                border: none;
            }
        }
    `,
	],
})
export class PdfPageComponent implements OnChanges, AfterViewInit, OnDestroy {
	src = input<string | PDFDocumentProxy>('');
	page = input<number>(1);
	zoom = input(100);
	onLoadComplete = input<(pdf: PDFDocumentProxy) => void>();
	onError = input<(error: unknown) => void>();

	@ViewChild('pdfCanvas') canvasRef?: ElementRef<HTMLCanvasElement>;
	private renderTask: { cancel: () => void; promise: Promise<void> } | null =
		null;

	isProxy(src: string | PDFDocumentProxy): src is PDFDocumentProxy {
		return typeof src !== 'string' && src !== null && 'numPages' in src;
	}

	ngOnChanges(changes: SimpleChanges) {
		if (
			this.isProxy(this.src()) &&
			(changes['src'] || changes['page'] || changes['zoom'])
		) {
			this.renderCanvasPage();
		}
	}

	ngAfterViewInit() {
		if (this.isProxy(this.src())) {
			this.renderCanvasPage();
		}
	}

	ngOnDestroy() {
		if (this.renderTask) {
			this.renderTask.cancel();
		}
	}

	async renderCanvasPage() {
		if (!this.isProxy(this.src()) || !this.canvasRef) return;

		// Cancel previous render
		if (this.renderTask) {
			this.renderTask.cancel();
		}

		const pdf = this.src() as PDFDocumentProxy;
		const pageNumber = this.page();

		try {
			const page = await pdf.getPage(pageNumber);
			const canvas = this.canvasRef.nativeElement;
			const context = canvas.getContext('2d');

			if (!context) return;

			const containerWidth =
				canvas.parentElement?.clientWidth || window.innerWidth;
			const unscaledViewport = page.getViewport({ scale: 1 });
			const scale = containerWidth / unscaledViewport.width;

			const minScale = Math.min(scale * MIN_PIXEL_RATIO, MAX_MIN_SCALE);
			const maxScale = Math.sqrt(
				MAX_CANVAS_PIXELS /
					(unscaledViewport.width * unscaledViewport.height),
			);
			const finalScale = Math.max(
				Math.min(scale * window.devicePixelRatio, maxScale),
				minScale,
			);

			const viewport = page.getViewport({ scale: finalScale });

			canvas.height = viewport.height;
			canvas.width = viewport.width;

			// Adjust CSS width to match container
			canvas.style.width = '100%';
			canvas.style.height = 'auto';

			const renderContext = {
				canvasContext: context,
				viewport: viewport,
			};

			this.renderTask = page.render(renderContext);
			await this.renderTask.promise;

			const onLoadComplete = this.onLoadComplete();
			if (onLoadComplete) {
				// Call load complete for consistency, though we passed the proxy in
				onLoadComplete(pdf);
			}
		} catch (error: unknown) {
			if (
				(error as { name?: string })?.name !==
				'RenderingCancelledException'
			) {
				console.error('Page render error:', error);
				this.handleError(error);
			}
		}
	}

	handleLoadComplete(pdf: PDFDocumentProxy) {
		const onLoadComplete = this.onLoadComplete();
		if (onLoadComplete) {
			onLoadComplete(pdf);
		}
	}

	handleError(error: unknown) {
		const onError = this.onError();
		if (onError) {
			onError(error);
		}
	}
}
