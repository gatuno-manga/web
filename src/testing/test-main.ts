import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { NgModule, provideZoneChangeDetection } from '@angular/core';
import { getTestBed } from '@angular/core/testing';
import {
	BrowserTestingModule,
	platformBrowserTesting,
} from '@angular/platform-browser/testing';

registerLocaleData(localePt);

// Setting `main` in angular.json replaces the environment that
// @angular/build:karma creates by default, so it is repeated here.
@NgModule({ providers: [provideZoneChangeDetection()] })
class TestModule {}

getTestBed().initTestEnvironment(
	[BrowserTestingModule, TestModule],
	platformBrowserTesting(),
	{ errorOnUnknownElements: true, errorOnUnknownProperties: true },
);

// Every spec runs in the same page: what one test saves would reach the next.
beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	for (const cookie of document.cookie.split('; ')) {
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is asynchronous and would delay every test
		document.cookie = `${cookie.split('=')[0]}=; path=/; max-age=0`;
	}
});
