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
	/** Radius of the halftone dots in each band of the drawings, from top to bottom. */
	protected readonly streetDots = Array.from(
		{ length: 12 },
		(_, band) => 0.2 + band * 0.1,
	);
	protected readonly wallDots = Array.from(
		{ length: 10 },
		(_, band) => 0.2 + band * 0.078,
	);

	constructor() {
		inject(MetaDataService).setMetaData({
			title: 'Página não encontrada',
			description: 'O endereço aberto não existe no Gatuno.',
			robots: 'noindex',
		});
	}
}
