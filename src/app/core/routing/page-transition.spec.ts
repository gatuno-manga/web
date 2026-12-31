import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';
import { TravellingCoverService } from '@core/services/browser/travelling-cover.service';
import { MotionService } from '@core/services/theme/motion.service';
import { animatePageChange } from './page-transition';

describe('animatePageChange', () => {
	let reduced: boolean;
	/** The address split among nested routes, as the router gives it. */
	const route = (path: string) =>
		path.split('/').reduceRight<ActivatedRouteSnapshot | null>(
			(firstChild, segment) =>
				({
					url: [{ path: segment }],
					firstChild,
				}) as unknown as ActivatedRouteSnapshot,
			null,
		) as ActivatedRouteSnapshot;

	const isAnimated = (from: string, to: string) => {
		const transition = {
			skipTransition: vi.fn().mockName('ViewTransition.skipTransition'),
			finished: Promise.resolve(),
		};
		TestBed.runInInjectionContext(() =>
			animatePageChange({
				transition,
				from: route(from),
				to: route(to),
			} as unknown as ViewTransitionInfo),
		);
		return !(vi.mocked(transition.skipTransition).mock.calls.length > 0);
	};

	beforeEach(() => {
		reduced = false;
		TestBed.configureTestingModule({
			providers: [
				{
					provide: MotionService,
					useValue: { reduced: () => reduced },
				},
			],
		});
	});

	it('animates the change to another page', () => {
		expect(isAnimated('books', 'books/b1')).toBe(true);
		expect(isAnimated('books/b1', 'books/b1/c1')).toBe(true);
	});

	it('does not animate filters, chapters nor the dashboard', () => {
		expect(isAnimated('books', 'books')).toBe(false);
		expect(isAnimated('books/b1/c1', 'books/b1/c2')).toBe(false);
		expect(isAnimated('dashboard/books', 'dashboard/users')).toBe(false);
	});

	it('keeps the cover when only the tab of the book changes', () => {
		const cover = TestBed.inject(TravellingCoverService);
		const card = document.createElement('div');
		document.body.append(card);
		cover.choose('b1', card);
		isAnimated('books', 'books/b1');

		isAnimated('books/b1', 'books/b1');

		expect(cover.arrived()?.bookId).toBe('b1');
		card.remove();
	});

	it('changes at once, cover included, with animations reduced', () => {
		reduced = true;
		const card = document.createElement('div');
		document.body.append(card);
		TestBed.inject(TravellingCoverService).choose('b1', card);

		expect(isAnimated('books', 'books/b1')).toBe(false);
		expect(card.style.viewTransitionName).toBe('');
		card.remove();
	});
});
