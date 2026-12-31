import { TestBed } from '@angular/core/testing';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { CollectionCardComponent } from './collection-card.component';

describe('CollectionCardComponent', () => {
	const render = (inputs: Record<string, unknown> = {}) => {
		TestBed.configureTestingModule({
			imports: [CollectionCardComponent, SharedTestingModule],
		});
		const fixture = TestBed.createComponent(CollectionCardComponent);
		const values = { name: 'Romance', bookCount: 3, ...inputs };
		for (const [name, value] of Object.entries(values)) {
			fixture.componentRef.setInput(name, value);
		}
		const opened = jasmine.createSpy('openMenu');
		fixture.componentInstance.openMenu.subscribe(opened);
		fixture.detectChanges();
		const element = fixture.nativeElement as HTMLElement;
		return { element, opened };
	};

	const meta = (inputs: Record<string, unknown>) => {
		TestBed.resetTestingModule();
		return render(inputs).element.querySelector('.meta')?.textContent;
	};

	it('tells how many books there are and only warns when others can see them', () => {
		expect(meta({ bookCount: 0 })).toBe('Nenhum livro');
		expect(meta({ bookCount: 1 })).toBe('1 livro');
		expect(meta({ bookCount: 12 })).toBe('12 livros');
		expect(meta({ bookCount: 12, isPublic: true })).toBe(
			'12 livros · Pública',
		);
	});

	it('never asks for more covers than the mosaic shows', () => {
		const { element } = render({
			covers: ['1', '2', '3', '4', '5'].map((n) => `/capa-${n}.webp`),
		});

		expect(element.querySelectorAll('img').length).toBe(4);
	});

	it('shows a mark instead of the covers of an empty collection', () => {
		const { element } = render();

		expect(element.querySelector('img')).toBeNull();
		expect(element.querySelector('app-icons')).not.toBeNull();
	});

	it('is a link only where there is a page to open', () => {
		expect(
			render({ link: '/collection/c1' })
				.element.querySelector('a')
				?.getAttribute('href'),
		).toBe('/collection/c1');
		TestBed.resetTestingModule();
		expect(render().element.querySelector('a')).toBeNull();
	});

	it('opens the menu by the button and by the right click', () => {
		const { element, opened } = render({ hasMenu: true });

		element.querySelector<HTMLElement>('button')?.click();
		element
			.querySelector('.cover')
			?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));

		expect(opened).toHaveBeenCalledTimes(2);
	});

	it('leaves the menu of the browser alone when it has none', () => {
		const { element, opened } = render();

		element
			.querySelector('.cover')
			?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));

		expect(element.querySelector('button')).toBeNull();
		expect(opened).not.toHaveBeenCalled();
	});
});
