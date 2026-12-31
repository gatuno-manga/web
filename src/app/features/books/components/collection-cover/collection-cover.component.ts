import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ImageFallbackDirective } from '@ui/directives/image-fallback.directive';

const MAX_COVERS = 4;

/** Mosaic of the covers of a collection. The size comes from the host. */
@Component({
	selector: 'app-collection-cover',
	imports: [IconsComponent, ImageFallbackDirective],
	template: `
		@for (cover of mosaic(); track $index) {
			<div class="piece">
				<img [src]="cover" alt="" loading="lazy" decoding="async" appImageFallback />
			</div>
		} @empty {
			<app-icons name="bookmark" size="32" />
		}
	`,
	styleUrl: './collection-cover.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[attr.data-count]': 'mosaic().length' },
})
export class CollectionCoverComponent {
	covers = input.required<string[]>();

	protected mosaic = computed(() => this.covers().slice(0, MAX_COVERS));
}
