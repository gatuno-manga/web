import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
	ChangeDetectionStrategy,
	Component,
	inject,
	OnInit,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import {
	NonNullableFormBuilder,
	ReactiveFormsModule,
	Validators,
} from '@angular/forms';
import { ModalNotificationService } from '@core/services/notification/modal-notification.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { WebsitesService } from '@features/dashboard/services/websites.service';
import {
	formatHeaders,
	parseHeaders,
} from '@features/dashboard/utils/website-headers';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import {
	ScriptTestContext,
	ScriptTestResult,
	Website,
	WebsitePayload,
} from '@models/website.models';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ButtonComponent } from '@ui/atoms/inputs/button/button.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { TextAreaComponent } from '@ui/atoms/inputs/text-area/text-area.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { finalize, Observable } from 'rxjs';

type ScriptField =
	| 'chapterExtractScript'
	| 'newBookExtractScript'
	| 'bookInfoExtractScript';

interface ScriptOption {
	field: ScriptField;
	context: ScriptTestContext;
	label: string;
	hint: string;
	placeholder: string;
}

@Component({
	selector: 'app-websites',
	imports: [
		ReactiveFormsModule,
		IconsComponent,
		ButtonComponent,
		SettingsPageComponent,
		SwitchComponent,
		TextAreaComponent,
		TextInputComponent,
	],
	templateUrl: './websites.component.html',
	styleUrl: './websites.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WebsitesComponent implements OnInit {
	private readonly websitesService = inject(WebsitesService);
	private readonly notificationService = inject(NotificationService);
	private readonly modalService = inject(ModalNotificationService);
	private readonly formBuilder = inject(NonNullableFormBuilder);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	readonly scripts: ScriptOption[] = [
		{
			field: 'chapterExtractScript',
			context: 'PAGES',
			label: 'Imagens do capítulo pela API do site',
			hint: 'Função que recebe { targetUrl } e devolve a lista de URLs absolutas das imagens, na ordem. A página não é aberta e o seletor é ignorado.',
			placeholder:
				'async ({ targetUrl }) => {\n  const id = targetUrl.split("/").pop();\n  const response = await fetch("https://api.exemplo.com/chapters/" + id);\n  return (await response.json()).pages;\n}',
		},
		{
			field: 'newBookExtractScript',
			context: 'NEW_BOOK',
			label: 'Obra nova',
			hint: 'Roda na página da obra e devolve title, description, authors, tags, covers e chapters. Cada capítulo pode trazer scanGroups: [{ name, url }], os créditos da tradução. Também pode chamar a API do site.',
			placeholder:
				'(async () => ({ title, covers: [], chapters: [] }))()',
		},
		{
			field: 'bookInfoExtractScript',
			context: 'UPDATE_BOOK',
			label: 'Atualização da obra',
			hint: 'Roda na página da obra e devolve covers e chapters. Cada capítulo pode trazer scanGroups: [{ name, url }], os créditos da tradução. Também pode chamar a API do site.',
			placeholder: '(async () => ({ covers: [], chapters: [] }))()',
		},
	];

	readonly websites = signal<Website[]>([]);
	readonly isLoading = signal(true);
	readonly loadFailed = signal(false);
	readonly isSaving = signal(false);

	/** The website in the form: null when it is closed, 'new' to register one. */
	readonly editing = signal<Website | 'new' | null>(null);
	readonly formError = signal<string | null>(null);

	readonly testing = signal<ScriptField | null>(null);
	readonly testResult = signal<{
		field: ScriptField;
		isValid: boolean;
		errors: string[];
		output: string;
	} | null>(null);

	readonly form = this.formBuilder.group({
		url: ['', Validators.required],
		isActive: true,
		selector: '',
		chapterExtractScript: '',
		newBookExtractScript: '',
		bookInfoExtractScript: '',
		preScript: '',
		posScript: '',
		headers: '',
		proxyUrl: '',
		useFlareSolverr: false,
	});
	readonly testUrl = this.formBuilder.control('');

	ngOnInit(): void {
		if (this.isBrowser) this.loadWebsites();
	}

	loadWebsites(): void {
		this.isLoading.set(true);
		this.loadFailed.set(false);
		this.websitesService
			.getWebsites()
			.pipe(finalize(() => this.isLoading.set(false)))
			.subscribe({
				next: (websites) => this.websites.set(websites),
				error: () => this.loadFailed.set(true),
			});
	}

	startCreate(): void {
		this.openForm('new');
		this.form.reset();
	}

	startEdit(website: Website): void {
		this.openForm(website);
		this.form.reset({
			url: website.url,
			isActive: website.isActive,
			selector: website.selector,
			chapterExtractScript: website.chapterExtractScript ?? '',
			newBookExtractScript: website.newBookExtractScript ?? '',
			bookInfoExtractScript: website.bookInfoExtractScript ?? '',
			preScript: website.preScript ?? '',
			posScript: website.posScript ?? '',
			headers: formatHeaders(website.headers),
			proxyUrl: website.proxyUrl ?? '',
			useFlareSolverr: website.useFlareSolverr,
		});
	}

	closeForm(): void {
		this.openForm(null);
	}

	save(): void {
		const website = this.readForm();
		const editing = this.editing();
		if (!website || !editing || this.isSaving()) return;

		this.isSaving.set(true);
		this.saveRequest(editing, website)
			.pipe(finalize(() => this.isSaving.set(false)))
			.subscribe({
				next: () => {
					this.notificationService.success('Site salvo.');
					this.closeForm();
					this.loadWebsites();
				},
				error: (error) => this.formError.set(this.reasonOf(error)),
			});
	}

	deleteWebsite(website: Website): void {
		this.modalService.show(
			`Excluir “${website.url}”?`,
			'Os livros dele continuam no acervo. Não dá para desfazer.',
			[
				{ label: 'Cancelar', type: 'secondary' },
				{
					label: 'Excluir',
					type: 'danger',
					callback: () => this.confirmDelete(website),
				},
			],
		);
	}

	private confirmDelete(website: Website): void {
		this.websitesService.deleteWebsite(website.id).subscribe({
			next: () => this.loadWebsites(),
			error: (error) =>
				this.notificationService.error(this.reasonOf(error)),
		});
	}

	testScript({ field, context }: ScriptOption): void {
		const headers = this.readHeaders();
		if (!headers || this.testing()) return;

		const script = this.form.controls[field].value.trim();
		const targetUrl = this.testUrl.value.trim();
		if (!script || !targetUrl) {
			this.showResult(field, {
				isValid: false,
				errors: ['Preencha o script e a URL de teste.'],
				result: undefined,
			});
			return;
		}

		this.testing.set(field);
		this.testResult.set(null);
		this.websitesService
			.testScript({
				targetUrl,
				script,
				context,
				headers,
				useFlareSolverr: this.form.controls.useFlareSolverr.value,
			})
			.pipe(finalize(() => this.testing.set(null)))
			.subscribe({
				next: (result) => this.showResult(field, result),
				error: (error) =>
					this.showResult(field, {
						isValid: false,
						errors: [this.reasonOf(error)],
						result: undefined,
					}),
			});
	}

	private openForm(website: Website | 'new' | null): void {
		this.editing.set(website);
		this.formError.set(null);
		this.testResult.set(null);
		this.testUrl.reset();
	}

	private saveRequest(
		editing: Website | 'new',
		website: WebsitePayload,
	): Observable<Website> {
		if (editing === 'new') {
			return this.websitesService.createWebsite(website);
		}
		return this.websitesService.updateWebsite(editing.id, website);
	}

	private readForm(): WebsitePayload | null {
		const headers = this.readHeaders();
		if (!headers) return null;

		const value = this.form.getRawValue();
		if (!value.url.trim()) {
			this.formError.set('Informe o endereço do site.');
			return null;
		}
		if (!value.selector.trim() && !value.chapterExtractScript.trim()) {
			this.formError.set(
				'Informe o script de API ou o seletor das imagens do capítulo.',
			);
			return null;
		}

		return {
			url: value.url.trim(),
			isActive: value.isActive,
			selector: value.selector.trim(),
			chapterExtractScript: value.chapterExtractScript.trim() || null,
			newBookExtractScript: value.newBookExtractScript.trim() || null,
			bookInfoExtractScript: value.bookInfoExtractScript.trim() || null,
			preScript: value.preScript.trim() || null,
			posScript: value.posScript.trim() || null,
			headers: Object.keys(headers).length ? headers : null,
			proxyUrl: value.proxyUrl.trim() || null,
			useFlareSolverr: value.useFlareSolverr,
		};
	}

	private readHeaders(): Record<string, string> | null {
		const { headers, invalidLine } = parseHeaders(
			this.form.controls.headers.value,
		);
		this.formError.set(
			invalidLine === null
				? null
				: `Cabeçalho inválido: "${invalidLine}". Use "Nome: valor", um por linha.`,
		);
		return headers;
	}

	private showResult(field: ScriptField, test: ScriptTestResult): void {
		this.testResult.set({
			field,
			isValid: test.isValid,
			errors: test.errors ?? [],
			output: JSON.stringify(test.result, null, 2) ?? '',
		});
	}

	private reasonOf(error: unknown): string {
		const message =
			error instanceof HttpErrorResponse ? error.error?.message : null;
		if (!message) return 'Não foi possível concluir. Tente de novo.';
		return Array.isArray(message) ? message.join(' ') : message;
	}
}
