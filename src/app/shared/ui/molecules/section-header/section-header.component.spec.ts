import { TestBed } from '@angular/core/testing';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { SectionHeaderComponent } from './section-header.component';

describe('SectionHeaderComponent', () => {
	const render = (inputs: Record<string, unknown>) => {
		TestBed.configureTestingModule({
			imports: [SectionHeaderComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(SectionHeaderComponent);
		for (const [name, value] of Object.entries(inputs)) {
			fixture.componentRef.setInput(name, value);
		}
		fixture.detectChanges();
		return fixture.nativeElement as HTMLElement;
	};

	it('offers no "Ver tudo" for a section without a page of its own', () => {
		const element = render({ title: 'Também em andamento' });

		expect(element.querySelector('h2')?.textContent).toBe(
			'Também em andamento',
		);
		expect(element.querySelector('a')).toBeNull();
	});

	it('links "Ver tudo" to the given page and tells which section it is', () => {
		const link = render({
			title: 'Novidades',
			link: '/books',
			queryParams: { orderBy: 'createdAt' },
		}).querySelector('a');

		expect(link?.getAttribute('href')).toBe('/books?orderBy=createdAt');
		expect(link?.getAttribute('aria-label')).toBe('Ver tudo: Novidades');
	});
});
