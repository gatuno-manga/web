import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	signal,
} from '@angular/core';
import { normalizeText } from '@features/user/utils/normalize-text';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { finalize, Observable } from 'rxjs';

interface MergeItem {
	id: string;
	name: string;
}

@Component({
	selector: 'app-merge-dialog',
	imports: [ButtonComponent, IconsComponent],
	templateUrl: './merge-dialog.component.html',
	styleUrl: './merge-dialog.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MergeDialogComponent {
	/** The one that stays. */
	target = input.required<MergeItem>();
	/** The ones that can be merged into the target. */
	items = input.required<MergeItem[]>();
	singular = input.required<string>();
	plural = input.required<string>();
	merge = input.required<(ids: string[]) => Observable<unknown>>();
	close = input.required<() => void>();

	readonly query = signal('');
	readonly selected = signal<ReadonlySet<string>>(new Set());
	readonly pending = signal(false);
	readonly failed = signal(false);

	readonly results = computed(() => {
		const query = normalizeText(this.query().trim());
		return this.items().filter(({ name }) =>
			normalizeText(name).includes(query),
		);
	});

	readonly confirmLabel = computed(() => {
		if (this.pending()) return 'Mesclando…';
		const count = this.selected().size;
		if (!count) return 'Mesclar';
		return `Mesclar ${count} ${count === 1 ? this.singular() : this.plural()}`;
	});

	toggle(id: string): void {
		const selected = new Set(this.selected());
		if (!selected.delete(id)) selected.add(id);
		this.selected.set(selected);
	}

	confirm(): void {
		if (this.pending() || !this.selected().size) return;

		this.pending.set(true);
		this.failed.set(false);
		this.merge()([...this.selected()])
			.pipe(finalize(() => this.pending.set(false)))
			.subscribe({
				next: () => this.close()(),
				error: () => this.failed.set(true),
			});
	}

	cancel(): void {
		if (!this.pending()) this.close()();
	}
}
