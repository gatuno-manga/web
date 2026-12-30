import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReaderSettingsFormComponent } from '@features/reading/components/readers';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';

@Component({
	selector: 'app-readings',
	standalone: true,
	imports: [ReaderSettingsFormComponent, SettingsPageComponent],
	templateUrl: './readings.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingsComponent {
	isListView = input<boolean>(false);
}
