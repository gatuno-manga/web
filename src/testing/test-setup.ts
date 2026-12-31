import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';

registerLocaleData(localePt);

// Every spec runs in the same page: what one test saves would reach the next.
beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	for (const cookie of document.cookie.split('; ')) {
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is asynchronous and would delay every test
		document.cookie = `${cookie.split('=')[0]}=; path=/; max-age=0`;
	}
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});
