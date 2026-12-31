import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { SavedPagesService } from '@features/books/services/saved-pages.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { Mock } from 'vitest';

import { ChaptersComponent } from './chapters.component';

describe('ChaptersComponent save page', () => {
	let fixture: ComponentFixture<ChaptersComponent>;
	let notifications: NotificationService;
	let savePage: Mock;
	let signedIn: Mock;

	const openDialog = () => {
		(fixture.componentInstance as any).savePage(
			{ id: 7, index: '0' },
			{ id: 'c1', bookId: 'b1' },
		);
		return notifications.modal()?.componentData as any;
	};

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [ChaptersComponent, SharedTestingModule],
		}).compileComponents();
		notifications = TestBed.inject(NotificationService);
		savePage = vi
			.spyOn(TestBed.inject(SavedPagesService), 'savePage')
			.mockReturnValue(undefined as never);
		signedIn = vi
			.spyOn(
				TestBed.inject(UserTokenService),
				'hasValidRefreshToken',
				'get',
			)
			.mockReturnValue(true);
		fixture = TestBed.createComponent(ChaptersComponent);
	});

	it('should close the dialog only after the page is saved', async () => {
		savePage.mockReturnValue(of({}));

		const result = openDialog().close('nota', true);
		expect(notifications.modal()).not.toBeNull();

		expect(await result).toBeNull();
		expect(savePage).toHaveBeenCalledTimes(1);
		expect(savePage).toHaveBeenCalledWith({
			pageId: 7,
			chapterId: 'c1',
			bookId: 'b1',
			comment: 'nota',
			isPublic: true,
		});
		expect(notifications.modal()).toBeNull();
	});

	it('should keep the dialog open with the reason when saving fails', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		savePage.mockReturnValue(
			throwError(() => new HttpErrorResponse({ status: 400 })),
		);

		const message = await openDialog().close('nota', false);

		expect(message).toBe('Esta página já está salva.');
		expect(notifications.modal()).not.toBeNull();
	});

	it('should not close another dialog opened while the page was being saved', async () => {
		savePage.mockReturnValue(of({}));

		const result = openDialog().close('nota', false);
		notifications.showModal('Outro', 'info', 'Outro');
		await result;

		expect(notifications.modal()?.title).toBe('Outro');
	});

	it('should ask signed-out readers to log in before they write a note', () => {
		signedIn.mockReturnValue(false);

		openDialog();

		expect(notifications.modal()?.component).toBeUndefined();
		expect(notifications.modal()?.title).toBe('Entre para salvar páginas');
	});
});
