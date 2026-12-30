import { TestBed } from '@angular/core/testing';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { HomeHeroComponent } from './home-hero.component';

describe('HomeHeroComponent', () => {
	const render = (inputs: Record<string, unknown> = {}) => {
		TestBed.configureTestingModule({
			imports: [HomeHeroComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(HomeHeroComponent);
		const all = {
			book: {
				id: 'b1',
				title: 'Lâmina Rubra',
				description: '',
				cover: 'http://covers.test/b1.jpg',
				totalChapters: 1,
				updatedAt: '',
			},
			primaryAction: { label: 'Ler agora', link: ['/books', 'b1'] },
			...inputs,
		};
		for (const [name, value] of Object.entries(all)) {
			fixture.componentRef.setInput(name, value);
		}
		fixture.detectChanges();
		return fixture.nativeElement as HTMLElement;
	};

	it('loads the cover with high priority, as the largest element on screen', () => {
		const cover = render().querySelector('img');

		expect(cover?.getAttribute('fetchpriority')).toBe('high');
		expect(cover?.getAttribute('loading')).toBe('eager');
		expect(cover?.getAttribute('alt')).toBe('Capa de Lâmina Rubra');
	});

	it('renders the actions as links', () => {
		const links = render({
			secondaryAction: { label: 'Ver livro', link: ['/books', 'b1'] },
		}).querySelectorAll('a');

		expect([...links].map((a) => a.textContent)).toEqual([
			'Ler agora',
			'Ver livro',
		]);
		expect(links[0].getAttribute('href')).toBe('/books/b1');
	});

	it('shows progress only when there is some', () => {
		expect(render().querySelector('.progress')).toBeNull();
		TestBed.resetTestingModule();
		const element = render({
			progress: { label: '118 de 120 capítulos lidos', ratio: 0.5 },
		});
		expect(element.querySelector('.progress')?.textContent).toContain(
			'118 de 120 capítulos lidos',
		);
		expect(
			element.querySelector<HTMLElement>('.track span')?.style.width,
		).toBe('50%');
	});
});
