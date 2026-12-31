import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EpubTocEntry } from '@features/reading/utils/epub';
import { EpubTocComponent } from './epub-toc.component';

describe('EpubTocComponent', () => {
	let fixture: ComponentFixture<EpubTocComponent>;
	let element: HTMLElement;
	const entries: EpubTocEntry[] = Array.from({ length: 40 }, (_, i) => ({
		title: `Trecho ${i}`,
		depth: i % 2,
		part: '',
		section: i,
		anchor: '',
	}));

	beforeEach(() => {
		fixture = TestBed.createComponent(EpubTocComponent);
		element = fixture.nativeElement;
		document.body.append(element);
		element.style.height = '200px';
		fixture.componentRef.setInput('entries', entries);
		fixture.componentRef.setInput('current', entries[30]);
	});

	it('marks the open section and brings it into view', () => {
		fixture.detectChanges();
		const current = element.querySelectorAll('[aria-current]');
		const list = element.querySelector('.body') as HTMLElement;

		expect(current.length).toBe(1);
		expect(current[0].textContent?.trim()).toBe('Trecho 30');
		expect(current[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(
			list.getBoundingClientRect().bottom,
		);
	});

	it('tells which section was chosen', () => {
		const chosen: EpubTocEntry[] = [];
		fixture.componentInstance.selected.subscribe((e) => chosen.push(e));
		fixture.detectChanges();
		element.querySelectorAll('button')[3].click();

		expect(chosen).toEqual([entries[3]]);
	});

	it('is a dialog that Escape closes when it opens over the page', () => {
		const closed = jasmine.createSpy();
		fixture.componentInstance.closed.subscribe(closed);
		fixture.componentRef.setInput('dialogTitle', 'O Último Farol');
		fixture.detectChanges();
		element
			.querySelector('[role="dialog"]')
			?.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
			);

		expect(closed).toHaveBeenCalledTimes(1);
	});
});
