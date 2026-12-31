import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { ContextMenuComponent } from './context-menu.component';
import { ContextMenuService } from './context-menu.service';

describe('ContextMenuComponent', () => {
	let component: ContextMenuComponent;
	let fixture: ComponentFixture<ContextMenuComponent>;
	let service: ContextMenuService;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [ContextMenuComponent, IconsComponent],
			providers: [ContextMenuService],
		}).compileComponents();

		fixture = TestBed.createComponent(ContextMenuComponent);
		component = fixture.componentInstance;
		service = TestBed.inject(ContextMenuService);
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should not be visible initially', () => {
		const menu = fixture.debugElement.query(By.css('.context-menu'));
		expect(menu).toBeNull();
	});

	it('should become visible when service state changes', () => {
		service.open(new MouseEvent('contextmenu'), [{ label: 'Test Item' }]);
		fixture.detectChanges();

		const menu = fixture.debugElement.query(By.css('.context-menu'));
		expect(menu).toBeTruthy();
	});

	it('should render items correctly', () => {
		service.open(new MouseEvent('contextmenu'), [
			{ label: 'Item 1', icon: 'edit' },
			{ label: 'Item 2', type: 'separator' },
			{ label: 'Item 3', danger: true },
		]);
		fixture.detectChanges();

		const items = fixture.debugElement.queryAll(By.css('.menu-item'));
		const separator = fixture.debugElement.query(By.css('.separator'));

		expect(items.length).toBe(2); // Separator is not a .menu-item
		expect(separator).toBeTruthy();
		expect(items[0].nativeElement.textContent).toContain('Item 1');
		expect(items[1].nativeElement.classList).toContain('danger');
	});

	it('should call action and close on item click', () => {
		const spy = jasmine.createSpy('action');
		service.open(new MouseEvent('contextmenu'), [
			{ label: 'Action', action: spy },
		]);
		fixture.detectChanges();

		const item = fixture.debugElement.query(By.css('.menu-item'));
		item.nativeElement.click();

		expect(spy).toHaveBeenCalled();
		expect(service.state().visible).toBeFalse();
	});

	it('does not run a disabled item, and stays open', () => {
		const spy = jasmine.createSpy('action');
		service.open(new MouseEvent('contextmenu'), [
			{ label: 'Action', action: spy, disabled: true },
		]);
		fixture.detectChanges();

		fixture.debugElement.query(By.css('.menu-item')).nativeElement.click();

		expect(spy).not.toHaveBeenCalled();
		expect(service.state().visible).toBeTrue();
	});

	it('should close on outside click', () => {
		service.open(new MouseEvent('contextmenu'), [{ label: 'Test' }]);
		fixture.detectChanges();

		document.dispatchEvent(new MouseEvent('click'));
		fixture.detectChanges();

		expect(service.state().visible).toBeFalse();
	});

	it('does not open, nor lock the page scroll, without items', () => {
		for (const items of [[], [{ type: 'separator' as const }]]) {
			service.open(new MouseEvent('contextmenu'), items);
			fixture.detectChanges();

			expect(
				fixture.debugElement.query(By.css('.context-menu')),
			).toBeNull();
			expect(document.body.style.overflow).toBe('');
		}
	});

	it('closes the open menu when the next one has no items', () => {
		service.open(new MouseEvent('contextmenu'), [{ label: 'Test' }]);
		fixture.detectChanges();
		expect(document.body.style.overflow).toBe('hidden');

		service.open(new MouseEvent('contextmenu'), []);
		fixture.detectChanges();

		expect(fixture.debugElement.query(By.css('.context-menu'))).toBeNull();
		expect(document.body.style.overflow).toBe('');
	});

	describe('with the keyboard', () => {
		let opener: HTMLButtonElement;

		const nextFrame = () =>
			new Promise((resolve) => requestAnimationFrame(resolve));
		const items = () =>
			Array.from<HTMLElement>(
				fixture.nativeElement.querySelectorAll('[role=menuitem]'),
			);
		const focusedLabel = () =>
			document.activeElement?.querySelector('.label')?.textContent;
		const press = (key: string) => {
			const event = new KeyboardEvent('keydown', {
				key,
				bubbles: true,
				cancelable: true,
			});
			document.activeElement?.dispatchEvent(event);
			return event;
		};
		const open = async (action = () => {}) => {
			service.open(new MouseEvent('contextmenu'), [
				{ label: 'Abrir', action },
				{ type: 'separator' },
				{ label: 'Baixar', disabled: true },
				{ label: 'Excluir' },
			]);
			fixture.detectChanges();
			await nextFrame();
		};

		beforeEach(() => {
			opener = document.createElement('button');
			document.body.append(opener, fixture.nativeElement);
			opener.focus();
		});

		afterEach(() => {
			opener.remove();
			fixture.nativeElement.remove();
		});

		it('is a named menu of items and separators', async () => {
			await open();
			const menu = fixture.nativeElement.querySelector('[role=menu]');

			expect(menu.getAttribute('aria-label')).toBeTruthy();
			expect(items().length).toBe(3);
			expect(menu.querySelectorAll('[role=separator]').length).toBe(1);
			expect(items()[1].getAttribute('aria-disabled')).toBe('true');
		});

		it('focuses the first item when it opens', async () => {
			await open();

			expect(focusedLabel()).toBe('Abrir');
		});

		it('walks through the items with the arrows and wraps around', async () => {
			await open();

			press('ArrowDown');
			expect(focusedLabel()).toBe('Baixar');
			press('ArrowDown');
			expect(focusedLabel()).toBe('Excluir');
			press('ArrowDown');
			expect(focusedLabel()).toBe('Abrir');
			press('ArrowUp');
			expect(focusedLabel()).toBe('Excluir');
		});

		it('goes to the ends with Home and End', async () => {
			await open();

			press('End');
			expect(focusedLabel()).toBe('Excluir');
			press('Home');
			expect(focusedLabel()).toBe('Abrir');
		});

		it('keeps its keys from the shortcuts of the page', async () => {
			const shortcut = jasmine.createSpy('shortcut');
			window.addEventListener('keydown', shortcut);
			await open();

			expect(press('ArrowDown').defaultPrevented).toBeTrue();
			press('Escape');
			window.removeEventListener('keydown', shortcut);

			expect(shortcut).not.toHaveBeenCalled();
		});

		it('closes with Escape and gives the focus back', async () => {
			await open();
			press('Escape');

			expect(service.state().visible).toBeFalse();
			expect(document.activeElement).toBe(opener);
		});

		it('does not keep the focus in the menu that leaves when nothing opened it', async () => {
			opener.blur();
			await open();
			expect(focusedLabel()).toBe('Abrir');
			press('Escape');

			expect(document.activeElement).toBe(document.body);
		});

		it('does not take the focus when it closes before the first frame', async () => {
			service.open(new MouseEvent('contextmenu'), [{ label: 'Abrir' }]);
			fixture.detectChanges();
			service.close();
			await nextFrame();

			expect(document.activeElement).toBe(opener);
		});

		it('gives the focus back when the service closes the menu', async () => {
			await open();
			service.close();
			fixture.detectChanges();

			expect(document.activeElement).toBe(opener);
		});

		it('closes with Tab and lets the focus leave from the opener', async () => {
			await open();
			const tab = press('Tab');

			expect(service.state().visible).toBeFalse();
			expect(tab.defaultPrevented).toBeFalse();
			expect(document.activeElement).toBe(opener);
		});

		it('gives the focus back before the action, which may move it', async () => {
			let focused: Element | null = null;
			await open(() => {
				focused = document.activeElement;
			});
			items()[0].click();

			expect(focused as Element | null).toBe(opener);
		});

		it('leaves the focus where an outside click put it', async () => {
			const other = document.createElement('button');
			document.body.append(other);
			await open();
			other.focus();
			other.click();
			const focused = document.activeElement;
			other.remove();

			expect(service.state().visible).toBeFalse();
			expect(focused).toBe(other);
		});
	});
});
