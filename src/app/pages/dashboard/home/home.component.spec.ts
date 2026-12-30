import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookService } from '@features/books/services/book.service';
import { DashboardService } from '@features/dashboard/services/dashboard.service';
import { DashboardProgress } from '@models/dashboard.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { NgxEchartsModule } from 'ngx-echarts';
import { of, throwError } from 'rxjs';

import { HomeComponent } from './home.component';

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
});
