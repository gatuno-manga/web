import { TestBed } from '@angular/core/testing';
import { UserTokenService } from '@core/services/auth/user-token.service';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { NotificationService } from '@core/services/notification/notification.service';
import { DownloadManagerService } from './download-manager.service';

describe('DownloadManagerService', () => {
	it('should hold site updates until the file arrives, since it is lost if the page reloads', async () => {
		TestBed.configureTestingModule({
			providers: [
				{ provide: UserTokenService, useValue: { accessToken: null } },
				{
					provide: NotificationService,
					useValue: {
						error: vi.fn().mockName('NotificationService.error'),
					},
				},
			],
		});
		const ongoingWork = TestBed.inject(OngoingWorkService);
		let failFetch!: (reason: Error) => void;
		vi.spyOn(window, 'fetch').mockReturnValue(
			new Promise((_, reject) => {
				failFetch = reject;
			}),
		);

		TestBed.inject(DownloadManagerService).startDownload(
			'b1',
			'Lâmina Rubra',
			'images',
		);
		expect(ongoingWork.isWorking()).toBe(true);

		failFetch(new Error('sem rede'));
		await new Promise((resolve) => setTimeout(resolve));
		expect(ongoingWork.isWorking()).toBe(false);
	});
});
