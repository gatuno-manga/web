import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { WebsitesService } from '@features/dashboard/services/websites.service';
import { Website } from '@models/website.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { WebsitesComponent } from './websites.component';

const website: Website = {
	id: 'w1',
	url: 'https://example.com',
	isActive: true,
	selector: '',
	chapterExtractScript: 'async ({ targetUrl }) => [targetUrl]',
	newBookExtractScript: null,
	bookInfoExtractScript: null,
	preScript: null,
	posScript: null,
	headers: { 'X-Api-Key': 'key' },
	proxyUrl: null,
	useFlareSolverr: true,
};

describe('WebsitesComponent', () => {
	let fixture: ComponentFixture<WebsitesComponent>;
	let component: WebsitesComponent;
	let service: MockedObject<WebsitesService>;

	const text = () => (fixture.nativeElement as HTMLElement).textContent;
	const click = (label: string) => {
		const buttons: HTMLButtonElement[] = Array.from(
			fixture.nativeElement.querySelectorAll('button'),
		);
		const button = buttons.find(
			(item) =>
				item.textContent?.trim() === label ||
				item.getAttribute('aria-label') === label,
		);
		if (!button) throw new Error(`no button "${label}"`);
		button.click();
		fixture.detectChanges();
	};

	beforeEach(async () => {
		service = {
			getWebsites: vi.fn().mockName('WebsitesService.getWebsites'),
			createWebsite: vi.fn().mockName('WebsitesService.createWebsite'),
			updateWebsite: vi.fn().mockName('WebsitesService.updateWebsite'),
			deleteWebsite: vi.fn().mockName('WebsitesService.deleteWebsite'),
			testScript: vi.fn().mockName('WebsitesService.testScript'),
		} as unknown as MockedObject<WebsitesService>;
		service.getWebsites.mockReturnValue(of([website]));
		service.createWebsite.mockReturnValue(of(website));
		service.updateWebsite.mockReturnValue(of(website));

		await TestBed.configureTestingModule({
			imports: [WebsitesComponent, SharedTestingModule],
			providers: [{ provide: WebsitesService, useValue: service }],
		}).compileComponents();

		fixture = TestBed.createComponent(WebsitesComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('saves an edited website as it was, except for the change', () => {
		click('Editar https://example.com');
		component.form.controls.proxyUrl.setValue('http://proxy:8080');

		click('Salvar');

		const { id, ...unchanged } = website;
		expect(service.updateWebsite).toHaveBeenCalledTimes(1);
		expect(service.updateWebsite).toHaveBeenCalledWith(id, {
			...unchanged,
			proxyUrl: 'http://proxy:8080',
		});
		expect(text()).toContain('Capítulos pela API');
	});

	it('clears an emptied field, so the chapters go back to the selector', () => {
		click('Editar https://example.com');
		component.form.patchValue({
			chapterExtractScript: ' ',
			headers: '',
			selector: '.page img',
		});

		click('Salvar');

		expect(service.updateWebsite).toHaveBeenCalledTimes(1);

		expect(service.updateWebsite).toHaveBeenCalledWith(
			'w1',
			expect.objectContaining({
				chapterExtractScript: null,
				headers: null,
				selector: '.page img',
			}),
		);
	});

	it('does not save a website with no way to get its chapters', () => {
		click('Novo site');
		component.form.controls.url.setValue('https://example.com');

		click('Salvar');

		expect(service.createWebsite).not.toHaveBeenCalled();
		expect(text()).toContain('script de API ou o seletor');
	});

	it('does not save headers it cannot read', () => {
		click('Editar https://example.com');
		component.form.controls.headers.setValue('X-Api-Key key');

		click('Salvar');

		expect(service.updateWebsite).not.toHaveBeenCalled();
		expect(text()).toContain('X-Api-Key key');
	});

	it('keeps the form open with the reason when the API refuses it', () => {
		service.updateWebsite.mockReturnValue(
			throwError(
				() =>
					new HttpErrorResponse({
						status: 400,
						error: { message: ['url must be a URL address'] },
					}),
			),
		);
		click('Editar https://example.com');

		click('Salvar');

		expect(text()).toContain('url must be a URL address');
		expect(component.editing()).toBe(website);
	});

	it('ties every label to its field', () => {
		click('Editar https://example.com');

		const labels: HTMLLabelElement[] = Array.from(
			fixture.nativeElement.querySelectorAll('label[for]'),
		);
		expect(labels.length).toBe(10);
		for (const label of labels) {
			expect(
				document.getElementById(label.htmlFor)?.tagName,
				label.textContent ?? '',
			).toMatch(/^(INPUT|TEXTAREA)$/);
		}
	});

	it('tests the chapter script as a chapter runs it, before it is saved', () => {
		service.testScript.mockReturnValue(
			of({ isValid: true, result: ['https://cdn.example.com/1.jpg'] }),
		);
		click('Editar https://example.com');
		component.form.controls.chapterExtractScript.setValue('async () => []');
		component.testUrl.setValue('https://example.com/chapter/1');

		click('Testar');

		expect(service.testScript).toHaveBeenCalledTimes(1);

		expect(service.testScript).toHaveBeenCalledWith({
			targetUrl: 'https://example.com/chapter/1',
			script: 'async () => []',
			context: 'PAGES',
			headers: { 'X-Api-Key': 'key' },
			useFlareSolverr: true,
		});
		expect(text()).toContain('Resultado válido');
		expect(text()).toContain('https://cdn.example.com/1.jpg');
		expect(service.updateWebsite).not.toHaveBeenCalled();
	});

	it('shows why a script test failed', () => {
		service.testScript.mockReturnValue(
			throwError(
				() =>
					new HttpErrorResponse({
						status: 502,
						error: { message: 'Script test failed: locked' },
					}),
			),
		);
		click('Editar https://example.com');
		component.testUrl.setValue('https://example.com/chapter/1');

		click('Testar');

		expect(text()).toContain('O teste falhou');
		expect(text()).toContain('Script test failed: locked');
	});
});
