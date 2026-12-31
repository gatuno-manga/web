import { BreakpointObserver } from '@angular/cdk/layout';
import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	ElementRef,
	Inject,
	Injector,
	inject,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core';
import { RouterModule, RouterOutlet } from '@angular/router';
import { HeaderStateService } from '@core/services/browser/header-state.service';
import { HeaderComponent } from '@ui/organisms/header/header.component';
import { SideNavComponent } from './side-nav/side-nav.component';

@Component({
	selector: 'app-default-outlet',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [HeaderComponent, RouterModule, RouterOutlet, SideNavComponent],
	templateUrl: './default-outlet.component.html',
	styleUrl: './default-outlet.component.scss',
})
export class DefaultOutletComponent {
	protected headerState = inject(HeaderStateService);
	private breakpointObserver = inject(BreakpointObserver);

	sidebarOpen = signal(false);
	isLargeScreen = signal(false);
	isScrolled = signal(false);
	isBrowser = false;

	readonly sidebarId = 'side-menu';

	private injector = inject(Injector);
	private destroyRef = inject(DestroyRef);
	private header = viewChild.required(HeaderComponent);
	private sidebarContent =
		viewChild.required<ElementRef<HTMLElement>>('sidebarContent');
	private content = viewChild.required<ElementRef<HTMLElement>>('content');
	private scrollSentinel =
		viewChild.required<ElementRef<HTMLElement>>('scrollSentinel');

	constructor(@Inject(PLATFORM_ID) platformId: object) {
		this.isBrowser = isPlatformBrowser(platformId);
		this.breakpointObserver
			.observe(['(min-width: 1200px)'])
			.subscribe((result) => {
				this.isLargeScreen.set(result.matches);
			});

		afterNextRender(() => this.trackScroll());
	}

	openSideNav() {
		this.sidebarOpen.set(true);
		this.slideContent('left');
		// O botão de menu some quando a sidebar abre, então o foco vai junto.
		this.afterRender(() =>
			this.sidebarContent().nativeElement.focus({ preventScroll: true }),
		);
	}

	closeSideNav() {
		if (!this.sidebarOpen()) return;
		this.sidebarOpen.set(false);
		this.slideContent('right');
		this.afterRender(() => this.header().focusMenuButton());
	}

	private afterRender(callback: () => void) {
		afterNextRender(callback, { injector: this.injector });
	}

	/**
	 * On large screens the sidebar takes room from the page. The page gets its
	 * new width at once and only moves along with the sidebar, as laying it out
	 * again on every frame would be slow.
	 */
	private slideContent(from: 'left' | 'right') {
		if (!this.isLargeScreen()) return;
		this.afterRender(() => {
			const sidebar = this.sidebarContent().nativeElement;
			const { transitionDuration, transitionTimingFunction } =
				getComputedStyle(sidebar);
			const distance = sidebar.offsetWidth * (from === 'left' ? -1 : 1);
			this.content().nativeElement.animate(
				[
					{ transform: `translateX(${distance}px)` },
					{ transform: 'none' },
				],
				{
					duration: Number.parseFloat(transitionDuration) * 1000,
					easing: transitionTimingFunction,
				},
			);
		});
	}

	private trackScroll() {
		const observer = new IntersectionObserver((entries) => {
			this.isScrolled.set(!entries[entries.length - 1].isIntersecting);
		});
		observer.observe(this.scrollSentinel().nativeElement);
		this.destroyRef.onDestroy(() => observer.disconnect());
	}
}
