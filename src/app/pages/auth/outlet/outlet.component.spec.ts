import {
	Component,
	provideZonelessChangeDetection,
	signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { OutletComponent } from './outlet.component';

@Component({
	template: `
		<input type="email" />
		<input type="password" autocomplete="new-password" />
	`,
})
class StepsPage {
	readonly canGoBack = signal(false);
	goBack(): void {
		this.canGoBack.set(false);
	}
}

describe('Auth OutletComponent', () => {
	let harness: RouterTestingHarness;
	let host: HTMLElement;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			providers: [
				provideZonelessChangeDetection(),
				provideRouter([
					{
						path: 'auth',
						component: OutletComponent,
						children: [{ path: 'login', component: StepsPage }],
					},
				]),
			],
		});
		harness = await RouterTestingHarness.create('/auth/login');
		host = harness.fixture.nativeElement;
	});

	const back = () => host.querySelector<HTMLElement>('.back');

	it('leaves to the start from the first step', () => {
		expect(back()?.getAttribute('href')).toBe('/');
	});

	it('returns to the previous step instead of leaving the page', async () => {
		const page = harness.fixture.debugElement.query(
			(node) => node.componentInstance instanceof StepsPage,
		).componentInstance as StepsPage;
		page.canGoBack.set(true);
		await harness.fixture.whenStable();
		expect(back()?.hasAttribute('href')).toBeFalse();

		back()?.click();
		await harness.fixture.whenStable();

		expect(page.canGoBack()).toBeFalse();
		expect(back()?.getAttribute('href')).toBe('/');
	});

	it('closes the eyes of the cat only while a password field is in use', async () => {
		const eyesClosed = async (selector: string, event: string) => {
			host.querySelector(selector)?.dispatchEvent(
				new FocusEvent(event, { bubbles: true }),
			);
			await harness.fixture.whenStable();
			return host.querySelector('.cat--eyes-closed') !== null;
		};

		expect(await eyesClosed('[type=email]', 'focusin')).toBeFalse();
		expect(await eyesClosed('[type=password]', 'focusin')).toBeTrue();
		expect(await eyesClosed('[type=password]', 'focusout')).toBeFalse();
	});

	it('hides the scenery from assistive technology', () => {
		for (const selector of ['.scene', '.moon', '.cat', '.paw']) {
			expect(host.querySelector(selector)?.ariaHidden).toBe('true');
		}
	});
});
