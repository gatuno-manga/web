import { Component, ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { GlobalErrorHandler } from './global-error-handler';

@Component({ template: '<button (click)="fail()"></button>' })
class FailingComponent {
	readonly error = new Error('boom');
	fail() {
		throw this.error;
	}
}

describe('GlobalErrorHandler', () => {
	it('should be the error handler of the app', () => {
		expect(appConfig.providers).toContainEqual({
			provide: ErrorHandler,
			useClass: GlobalErrorHandler,
		});
	});

	it('should log an exception of a component with the page where it happened', () => {
		const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
		TestBed.configureTestingModule({
			providers: [
				{ provide: ErrorHandler, useClass: GlobalErrorHandler },
			],
			rethrowApplicationErrors: false,
		});
		const fixture = TestBed.createComponent(FailingComponent);

		fixture.nativeElement.querySelector('button').click();

		expect(log).toHaveBeenCalledTimes(1);

		expect(log).toHaveBeenCalledWith(
			`Erro não tratado em ${location.pathname}:`,
			fixture.componentInstance.error,
		);
	});

	it('should receive the errors that happen outside of Angular', async () => {
		const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
		TestBed.configureTestingModule({
			providers: appConfig.providers,
			rethrowApplicationErrors: false,
		});
		TestBed.inject(ErrorHandler);
		const error = new Error('outside');

		window.dispatchEvent(new ErrorEvent('error', { error }));

		// Vitest logs these errors too.
		const own = log.mock.calls.filter(
			([first]) => typeof first === 'string',
		);
		expect(own).toEqual([
			[`Erro não tratado em ${location.pathname}:`, error],
		]);
	});
});
