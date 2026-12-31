import {
	Component,
	provideZonelessChangeDetection,
	signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsRowComponent } from '@features/user/components/settings-row/settings-row.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { SettingsSearchDirective } from './settings-search.directive';

@Component({
	imports: [
		SettingsPageComponent,
		SettingsRowComponent,
		SettingsSectionComponent,
		SettingsSearchDirective,
	],
	template: `
		<div [appSettingsSearch]="query()" #search="settingsSearch">
			<app-settings-page heading="Aparência" [embedded]="true">
				<app-settings-section heading="Idioma">
					<app-settings-row label="Idioma do site" />
				</app-settings-section>
				<app-settings-section heading="Capítulos">
					<app-settings-row label="Separador decimal" />
					<app-settings-row label="Ordem" />
				</app-settings-section>
				<button class="page-action">Sair da conta</button>
			</app-settings-page>
			<app-settings-page heading="Leitura" [embedded]="true">
				<div class="settings-group">
					<div class="group-title">Privacidade</div>
					<div class="setting-item">Borrar ao sair</div>
					<div class="setting-item">Tela ligada</div>
				</div>
			</app-settings-page>
			<app-settings-page heading="Segurança" [embedded]="true">
				<app-settings-section heading="Aparelhos conectados">
					@for (device of devices(); track device) {
						<app-settings-row [label]="device" />
					}
				</app-settings-section>
			</app-settings-page>
		</div>
		<p class="matches">{{ search.hasMatches() }}</p>
	`,
})
class HostComponent {
	query = signal('');
	devices = signal<string[]>([]);
}

describe('SettingsSearchDirective', () => {
	let fixture: ComponentFixture<HostComponent>;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [provideZonelessChangeDetection()],
		});
		fixture = TestBed.createComponent(HostComponent);
		document.body.appendChild(fixture.nativeElement);
		await fixture.whenStable();
	});

	const search = async (query: string) => {
		fixture.componentInstance.query.set(query);
		await fixture.whenStable();
	};
	const visibleRows = () =>
		(
			Array.from(
				fixture.nativeElement.querySelectorAll(
					'app-settings-row, .setting-item',
				),
			) as HTMLElement[]
		)
			.filter((row) => row.checkVisibility())
			.map((row) => row.textContent?.trim());
	const hasMatches = () =>
		fixture.nativeElement.querySelector('.matches').textContent;

	it('leaves only the matching setting, without accents or case', async () => {
		await search('IDIOMA');
		expect(visibleRows()).toEqual(['Idioma do site']);

		await search('capitulos separador');
		expect(visibleRows()).toEqual(['Separador decimal']);
	});

	it('finds the settings of the reader form', async () => {
		await search('borrar');

		expect(visibleRows()).toEqual(['Borrar ao sair']);
	});

	it('shows every setting of a page found by its name', async () => {
		await search('aparencia');

		expect(visibleRows()).toEqual([
			'Idioma do site',
			'Separador decimal',
			'Ordem',
		]);
	});

	it('hides what belongs to the page and is not a setting', async () => {
		const action: HTMLElement =
			fixture.nativeElement.querySelector('.page-action');
		await search('idioma');
		expect(action.checkVisibility()).toBe(false);

		await search('');
		expect(action.checkVisibility()).toBe(true);
	});

	it('tells when nothing matches and brings everything back when cleared', async () => {
		await search('xyz');
		expect(visibleRows()).toEqual([]);
		expect(hasMatches()).toBe('false');

		await search('');
		expect(visibleRows().length).toBe(5);
		expect(hasMatches()).toBe('true');
	});

	it('finds what loads after the search', async () => {
		await search('firefox');
		expect(hasMatches()).toBe('false');

		fixture.componentInstance.devices.set(['Chrome', 'Firefox']);
		await fixture.whenStable();
		// The observer answers in a microtask after the render.
		await new Promise((resolve) => setTimeout(resolve));
		await fixture.whenStable();

		expect(visibleRows()).toEqual(['Firefox']);
		expect(hasMatches()).toBe('true');
	});
});
