import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CookieService } from '@core/services/auth/cookie.service';
import { UserTokenService } from '@core/services/auth/user-token.service';
import {
	SENSITIVE_CONTENT_COOKIE,
	SENSITIVE_CONTENT_COOKIE_NAME,
} from '@core/tokens/sensitive-content-cookie.token';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { SensitiveContentService } from './sensitive-content.service';

describe('SensitiveContentService react to userIdSignal', () => {
	let sensitiveContentService: SensitiveContentService;
	let userIdSignal = signal<string | null>(null);

	beforeEach(() => {
		userIdSignal = signal<string | null>(null);

		const userTokenSpy = {
			userIdSignal: userIdSignal.asReadonly(),
			hasValidAccessTokenSignal: signal(false).asReadonly(),
		};

		const cookieSpy = {
			get: vi.fn().mockName('CookieService.get'),
			set: vi.fn().mockName('CookieService.set'),
			delete: vi.fn().mockName('CookieService.delete'),
		};
		cookieSpy.get.mockReturnValue(null);

		TestBed.configureTestingModule({
			providers: [
				SensitiveContentService,
				{ provide: PLATFORM_ID, useValue: 'browser' },
				{ provide: UserTokenService, useValue: userTokenSpy },
				{ provide: CookieService, useValue: cookieSpy },
			],
		});

		sensitiveContentService = TestBed.inject(SensitiveContentService);
	});

	it('trocar userIdSignal chama invalidateCache', () => {
		vi.spyOn(sensitiveContentService, 'invalidateCache');

		userIdSignal.set('user-123');
		TestBed.flushEffects();

		expect(sensitiveContentService.invalidateCache).toHaveBeenCalledTimes(
			1,
		);

		userIdSignal.set(null);
		TestBed.flushEffects();

		expect(sensitiveContentService.invalidateCache).toHaveBeenCalledTimes(
			2,
		);
	});
});

describe('SensitiveContentService on the server', () => {
	const allowedBy = (cookie: string | undefined) => {
		TestBed.resetTestingModule();
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [
				{ provide: PLATFORM_ID, useValue: 'server' },
				{ provide: SENSITIVE_CONTENT_COOKIE, useValue: cookie },
			],
		});
		return TestBed.inject(SensitiveContentService).getContentAllow();
	};

	it('should start from what the visitor of this request allows', () => {
		expect(allowedBy('["gore","violence"]')).toEqual(['gore', 'violence']);
		expect(allowedBy(undefined)).toEqual([]);
	});

	it('should allow nothing when the cookie was tampered with', () => {
		const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
		for (const cookie of ['5', 'null', '{"a":1}', '[1]', 'not json']) {
			expect(allowedBy(cookie), cookie).toEqual([]);
		}
		// Anyone could fill the log of the server.
		expect(log).not.toHaveBeenCalled();
	});

	it('should read the same cookie that the browser saves', () => {
		TestBed.configureTestingModule({ imports: [SharedTestingModule] });
		const service = TestBed.inject(SensitiveContentService);
		service.setContentAllow(['gore']);
		const saved = document.cookie.split('; ');
		TestBed.inject(CookieService).delete(service.KEY);

		expect(document.cookie).not.toContain(SENSITIVE_CONTENT_COOKIE_NAME);
		expect(saved).toContain(
			`${SENSITIVE_CONTENT_COOKIE_NAME}=${encodeURIComponent('["gore"]')}`,
		);
	});
});
