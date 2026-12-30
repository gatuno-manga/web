import {
	ChangeDetectionStrategy,
	Component,
	inject,
	input,
	OnInit,
} from '@angular/core';
import { MetaDataService } from '@core/services/browser/meta-data.service';

/** One settings page, alone in its route or as a part of "Todas". */
@Component({
	selector: 'app-settings-page',
	template: `
		@if (embedded()) {
			<h2>{{ heading() }}</h2>
		} @else {
			<header>
				<h1>{{ heading() }}</h1>
				<p>{{ description() }}</p>
			</header>
		}
		<ng-content />
	`,
	styleUrl: './settings-page.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class.embedded]': 'embedded()',
		'[style.--page-name]': `'"' + heading() + '"'`,
	},
})
export class SettingsPageComponent implements OnInit {
	private readonly metaService = inject(MetaDataService);

	heading = input.required<string>();
	description = input.required<string>();
	embedded = input<boolean>(false);

	ngOnInit(): void {
		if (this.embedded()) return;
		this.metaService.setMetaData({
			title: this.heading(),
			description: this.description(),
		});
	}
}
