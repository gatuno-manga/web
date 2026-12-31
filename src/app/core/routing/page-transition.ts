import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';
import { TravellingCoverService } from '@core/services/browser/travelling-cover.service';
import { MotionService } from '@core/services/theme/motion.service';

/** Fades from one page to another, taking the cover along when a book is opened. */
export function animatePageChange({
	transition,
	from,
	to,
}: ViewTransitionInfo): void {
	const cover = inject(TravellingCoverService);
	const origin = pathOf(from);
	const destination = pathOf(to);

	const isSamePage = origin.join('/') === destination.join('/');

	if (inject(MotionService).reduced() || isSamePlace(origin, destination)) {
		// The tabs of a book are in its address, and the page still uses the cover.
		if (!isSamePage) cover.stay();
		transition.skipTransition();
		return;
	}
	cover.travel(destination, transition.finished);
}

/** Filters, pages of a list and chapters change the content, not the place. */
function isSamePlace(origin: string[], destination: string[]): boolean {
	return (
		origin.join('/') === destination.join('/') ||
		(isChapter(origin) && isChapter(destination)) ||
		(origin[0] === 'dashboard' && destination[0] === 'dashboard')
	);
}

function isChapter(path: string[]): boolean {
	return path[0] === 'books' && path.length === 3;
}

function pathOf(route: ActivatedRouteSnapshot): string[] {
	const path: string[] = [];
	for (
		let current: ActivatedRouteSnapshot | null = route;
		current;
		current = current.firstChild
	) {
		path.push(...current.url.map((segment) => segment.path));
	}
	return path;
}
