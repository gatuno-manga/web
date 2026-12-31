import {
	ChangeDetectionStrategy,
	Component,
	input,
	ViewEncapsulation,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ThemeService } from '@core/services/theme/theme.service';
import { BookService } from '@features/books/services/book.service';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { DashboardProgress } from '@models/dashboard.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { NgxEchartsModule } from 'ngx-echarts';
import { of, throwError } from 'rxjs';

import { HomeComponent } from './home.component';

@Component({
	template: '',
	styleUrl: '../../../../../public/assets/scss/global.scss',
	encapsulation: ViewEncapsulation.None,
	changeDetection: ChangeDetectionStrategy.OnPush,
})
class GlobalStylesComponent {}

@Component({
	template: '{{ read()() }}',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
class ReaderComponent {
	readonly read = input.required<() => string>();
}

function contrast(foreground: string, background: string): number {
	const luminance = (color: string) => {
		expect(color).toMatch(/^#[0-9a-f]{6}$/i);
		const [r, g, b] = [1, 3, 5]
			.map((start) => parseInt(color.slice(start, start + 2), 16) / 255)
			.map((c) =>
				c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
			);
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [dark, light] = [luminance(foreground), luminance(background)].sort(
		(a, b) => a - b,
	);
	return (light + 0.05) / (dark + 0.05);
}

describe('HomeComponent', () => {
	let component: HomeComponent;
	let fixture: ComponentFixture<HomeComponent>;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [
				HomeComponent,
				SharedTestingModule,
				NgxEchartsModule.forRoot({
					echarts: () => import('echarts'),
				}),
			],
		}).compileComponents();

		fixture = TestBed.createComponent(HomeComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('lists the books being processed even when their covers fail', () => {
		spyOn(console, 'error');
		spyOn(TestBed.inject(BookService), 'getBooksByIds').and.returnValue(
			throwError(() => new Error('offline')),
		);
		const progress = { books: [{ id: 'b1', title: 'Livro b1' }] };
		spyOn(
			TestBed.inject(DashboardService),
			'getProgressBooks',
		).and.returnValue(of(progress as DashboardProgress));

		component.ngOnInit();

		expect(component.progressBooks().books.map(({ id }) => id)).toEqual([
			'b1',
		]);
	});

	describe('chart colors', () => {
		let themeService: ThemeService;

		const charts = () =>
			[
				component.scrapingStatusChartOption(),
				component.chapterStatusChartOption(),
				component.sensitiveContentChartOption(),
				component.tagsChartOption(),
			] as any[];
		const textColors = () =>
			charts().flatMap((chart) => [
				chart.title.textStyle.color,
				chart.tooltip.textStyle.color,
				...(chart.xAxis
					? [
							chart.xAxis[0].axisLabel.color,
							chart.yAxis[0].axisLabel.color,
						]
					: [chart.series[0].emphasis.label.color]),
			]);
		const setTheme = (theme: string) => {
			themeService.setTheme(theme);
			TestBed.tick();
		};

		beforeEach(() => {
			TestBed.createComponent(GlobalStylesComponent);
			themeService = TestBed.inject(ThemeService);
		});

		afterEach(() => {
			themeService.clearCustomColors();
			setTheme('light');
		});

		for (const theme of [
			'light',
			'dark',
			'true-dark',
			'dracula',
			'slate',
		]) {
			it(`keeps the text readable in the ${theme} theme`, () => {
				setTheme(theme);
				const card = document.createElement('div');
				card.style.color = 'var(--app-background-color)';
				document.body.append(card);
				const cardColor = getComputedStyle(card).color;
				card.style.color = charts()[0].tooltip.backgroundColor;
				expect(getComputedStyle(card).color).toBe(cardColor);
				card.remove();

				for (const color of textColors()) {
					expect(
						contrast(color, charts()[0].tooltip.backgroundColor),
					).toBeGreaterThanOrEqual(4.5);
				}
			});
		}

		it('draws the grid lines in every theme', () => {
			const context = document.createElement('canvas').getContext('2d');
			for (const theme of [
				'light',
				'dark',
				'true-dark',
				'dracula',
				'slate',
			]) {
				setTheme(theme);
				(context as CanvasRenderingContext2D).strokeStyle = '#ff00ff';
				(context as CanvasRenderingContext2D).strokeStyle =
					charts()[2].yAxis[0].splitLine.lineStyle.color;
				expect(context?.strokeStyle).not.toBe('#ff00ff');
			}
		});

		it('redraws with the new colors in the same render as the theme', () => {
			setTheme('dark');
			const reader = TestBed.createComponent(ReaderComponent);
			reader.componentRef.setInput('read', () => textColors()[0]);
			reader.autoDetectChanges();
			expect(reader.nativeElement.textContent).toBe('#e9e1d1');

			setTheme('light');

			expect(reader.nativeElement.textContent).toBe('#2b2d31');
		});

		it('follows the theme and the custom colors', () => {
			setTheme('dark');
			expect(new Set(textColors())).toEqual(new Set(['#e9e1d1']));

			setTheme('light');
			expect(new Set(textColors())).toEqual(new Set(['#2b2d31']));

			themeService.setCustomColors({ '--primary-color': '#123456' });
			TestBed.tick();
			expect(charts()[3].series[0].itemStyle.color).toBe('#123456');
		});
	});
});
