import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconsComponent } from '@ui/atoms/icons/icons.component';

/** A number of the panel. Without a value, it holds its place as a skeleton. */
@Component({
	selector: 'app-number-card',
	imports: [DecimalPipe, IconsComponent, NgTemplateOutlet, RouterLink],
	template: `
		<ng-template #content>
			<span class="label">
				{{ label() }}
				@if (link()) {
					<app-icons name="arrow-right" size="16px" />
				}
			</span>
			@if (value() === undefined) {
				<span class="skeleton"></span>
			} @else {
				<span class="value">{{ value() | number }}</span>
			}
		</ng-template>

		@if (link(); as path) {
			<a class="card" [routerLink]="path">
				<ng-container [ngTemplateOutlet]="content" />
			</a>
		} @else {
			<div class="card">
				<ng-container [ngTemplateOutlet]="content" />
			</div>
		}
	`,
	styleUrl: './number-card.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NumberCardComponent {
	label = input.required<string>();
	value = input<number>();
	link = input<string>();
}
