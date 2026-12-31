import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MetaDataService } from '@core/services/browser/meta-data.service';

@Component({
	selector: 'app-not-found',
	imports: [RouterLink],
	templateUrl: './not-found.component.html',
	styleUrl: './not-found.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {
	constructor() {
		inject(MetaDataService).setMetaData({
			title: 'Página não encontrada',
			description: 'O endereço aberto não existe no Gatuno.',
			robots: 'noindex',
		});
	}
}
