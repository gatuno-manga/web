import { InjectionToken } from '@angular/core';

/** Layout of the books page saved by the visitor. Only the server provides it: it has no localStorage. */
export const BOOKS_LAYOUT_COOKIE = new InjectionToken<string | undefined>(
	'BooksLayoutCookie',
);
