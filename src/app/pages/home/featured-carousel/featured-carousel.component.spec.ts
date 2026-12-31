import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookSummary } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { FeaturedCarouselComponent } from './featured-carousel.component';

const SLIDE_DURATION_MS = 8000;

describe('FeaturedCarouselComponent', () => {
	let fixture: ComponentFixture<FeaturedCarouselComponent>;
	let element: HTMLElement;

	const books = ['A', 'B', 'C'].map(
		(title): BookSummary => ({
			id: title,
			title,
			description: '',
			cover: null,
			totalChapters: 1,
			updatedAt: '',
		}),
	);

	const setup = (reducedMotion = false, list = books) => {
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			matches: reducedMotion,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
		} as unknown as MediaQueryList);
		TestBed.configureTestingModule({
			imports: [FeaturedCarouselComponent, SharedTestingModule],
		});
		fixture = TestBed.createComponent(FeaturedCarouselComponent);
		fixture.componentRef.setInput('books', list);
		fixture.detectChanges();
		element = fixture.nativeElement;
	};
	const wait = async (ms: number) => {
		await vi.advanceTimersByTimeAsync(ms);
		fixture.detectChanges();
	};
	const title = () => element.querySelector('h2')?.textContent;
	const dots = () => element.querySelectorAll<HTMLButtonElement>('.dot');
	const dispatch = (type: string) => {
		element.dispatchEvent(new Event(type));
		fixture.detectChanges();
	};

	afterEach(() => fixture.destroy());

	it('renders only the slide on screen', () => {
		setup();

		expect(element.querySelectorAll('app-home-hero').length).toBe(1);
		expect(title()).toBe('A');
	});

	it('advances on its own and goes back to the first after the last', async () => {
		vi.useFakeTimers();
		setup();

		await wait(SLIDE_DURATION_MS);
		expect(title()).toBe('B');
		await wait(SLIDE_DURATION_MS);
		await wait(SLIDE_DURATION_MS);
		expect(title()).toBe('A');
		fixture.destroy();
		await vi.runAllTimersAsync();
	});

	for (const [start, end] of [
		['mouseenter', 'mouseleave'],
		['focusin', 'focusout'],
	]) {
		it(`stays on the slide between ${start} and ${end}`, async () => {
			vi.useFakeTimers();
			setup();

			dispatch(start);
			await wait(SLIDE_DURATION_MS * 3);
			expect(title()).toBe('A');

			dispatch(end);
			await wait(SLIDE_DURATION_MS);
			expect(title()).toBe('B');
			fixture.destroy();
			await vi.runAllTimersAsync();
		});
	}

	it('never moves by itself for who prefers reduced motion', async () => {
		vi.useFakeTimers();
		setup(true);

		await wait(SLIDE_DURATION_MS * 3);

		expect(title()).toBe('A');
	});

	it('shows the chosen slide and stops rotating', async () => {
		vi.useFakeTimers();
		setup();

		dots()[2].click();
		fixture.detectChanges();
		expect(title()).toBe('C');
		expect(dots()[2].getAttribute('aria-current')).toBe('true');

		await wait(SLIDE_DURATION_MS * 3);
		expect(title()).toBe('C');
	});

	it('offers no slide picker for a single book', () => {
		setup(false, books.slice(0, 1));

		expect(dots().length).toBe(0);
	});
});
