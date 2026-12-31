import {
	HttpClientTestingModule,
	HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ScriptTestPayload, WebsitePayload } from '@models/website.models';
import { WebsitesService } from './websites.service';

describe('WebsitesService', () => {
	let service: WebsitesService;
	let httpMock: HttpTestingController;
	const website = { url: 'https://example.com' } as WebsitePayload;

	beforeEach(() => {
		TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
		service = TestBed.inject(WebsitesService);
		httpMock = TestBed.inject(HttpTestingController);
	});

	afterEach(() => httpMock.verify());

	it('uses the website routes of the API', () => {
		service.getWebsites().subscribe();
		httpMock.expectOne({ method: 'GET', url: 'website' }).flush([]);

		service.createWebsite(website).subscribe();
		const create = httpMock.expectOne({ method: 'POST', url: 'website' });
		expect(create.request.body).toEqual(website);

		service.updateWebsite('w1', website).subscribe();
		const update = httpMock.expectOne({
			method: 'PATCH',
			url: 'website/w1',
		});
		expect(update.request.body).toEqual(website);

		service.deleteWebsite('w1').subscribe();
		httpMock.expectOne({ method: 'DELETE', url: 'website/w1' });
	});

	it('sends the whole script test', () => {
		const test: ScriptTestPayload = {
			targetUrl: 'https://example.com/chapter/1',
			script: 'async () => []',
			context: 'PAGES',
			headers: { 'X-Api-Key': 'key' },
			useFlareSolverr: false,
		};

		service.testScript(test).subscribe();

		const request = httpMock.expectOne({
			method: 'POST',
			url: 'website/test-script',
		});
		expect(request.request.body).toEqual(test);
	});
});
