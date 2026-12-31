import {
	ChangeDetectionStrategy,
	Component,
	input,
	signal,
} from '@angular/core';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';

export interface RandomFilterResult {
	tags: boolean;
	types: boolean;
	sensitive: boolean;
}

@Component({
	selector: 'app-random-filter-modal',
	standalone: true,
	imports: [ButtonComponent, SwitchComponent],
	templateUrl: './random-filter-modal.component.html',
	styleUrls: ['./random-filter-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RandomFilterModalComponent {
	close = input<(result: RandomFilterResult | null) => void>();

	randomizeTags = signal<boolean>(true);
	randomizeTypes = signal<boolean>(true);
	randomizeSensitive = signal<boolean>(false);

	confirm(): void {
		const closeFunc = this.close();
		if (closeFunc) {
			closeFunc({
				tags: this.randomizeTags(),
				types: this.randomizeTypes(),
				sensitive: this.randomizeSensitive(),
			});
		}
	}

	cancel(): void {
		const closeFunc = this.close();
		if (closeFunc) {
			closeFunc(null);
		}
	}
}
