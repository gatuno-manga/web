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
		this.focusAfterRender(() =>
			this.sidebarContent().nativeElement.focus({ preventScroll: true }),
		);
	}

	closeSideNav() {
		if (!this.sidebarOpen()) return;
		this.sidebarOpen.set(false);
		this.focusAfterRender(() => this.header().focusMenuButton());
	}

	/** O botão de menu some quando a sidebar abre, então o foco vai junto. */
	private focusAfterRender(focus: () => void) {
		afterNextRender(focus, { injector: this.injector });
	}

	private trackScroll() {
		const observer = new IntersectionObserver((entries) => {
			this.isScrolled.set(!entries[entries.length - 1].isIntersecting);
		});
		observer.observe(this.scrollSentinel().nativeElement);
		this.destroyRef.onDestroy(() => observer.disconnect());
	}
}
