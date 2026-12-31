import { InjectionToken } from '@angular/core';

/** Sensitive content the visitor allows. Only the server provides it: `CookieService` reads nothing there. */
export const SENSITIVE_CONTENT_COOKIE = new InjectionToken<string | undefined>(
	'SensitiveContentCookie',
);

/** Name as the browser sends it: Express decodes the values of the cookies, but not their names. */
export const SENSITIVE_CONTENT_COOKIE_NAME = encodeURIComponent(
	'@gatuno/sensitive-content-allow',
);
