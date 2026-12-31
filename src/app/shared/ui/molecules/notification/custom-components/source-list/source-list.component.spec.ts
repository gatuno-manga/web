import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SourceListComponent } from './source-list.component';

describe('SourceListComponent', () => {
	let component: SourceListComponent;
	let fixture: ComponentFixture<SourceListComponent>;

	const add = (url: string) => {
		component.setNewUrl(url);
		component.addSource();
	};

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [SourceListComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(SourceListComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('urls', ['https://example.com/manga']);
		fixture.detectChanges();
	});

	it('adds a valid URL to the end, because the first one is the main source', () => {
		add('https://other.com/manga');

		expect(component.urls()).toEqual([
			'https://example.com/manga',
			'https://other.com/manga',
		]);
		expect(component.newUrl()).toBe('');
	});

	for (const [reason, url, message] of [
		['is not a URL', 'invalid-url', 'inválida'],
		['is not http', 'ftp://example.com/manga', 'http://'],
		[
			'differs only by the last slash',
			'https://example.com/manga/',
			'já está na lista',
		],
	]) {
		it(`refuses an address that ${reason}, and says why`, () => {
			add(url);

			expect(component.urls().length).toBe(1);
			expect(component.urlError()).toContain(message);
		});
	}
});
