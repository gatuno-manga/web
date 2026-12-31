import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
	ScriptTestPayload,
	ScriptTestResult,
	Website,
	WebsitePayload,
} from '@models/website.models';
import { Observable } from 'rxjs';

@Injectable({
	providedIn: 'root',
})
export class WebsitesService {
	private readonly http = inject(HttpClient);

	getWebsites(): Observable<Website[]> {
		return this.http.get<Website[]>('website');
	}

	createWebsite(website: WebsitePayload): Observable<Website> {
		return this.http.post<Website>('website', website);
	}

	updateWebsite(id: string, website: WebsitePayload): Observable<Website> {
		return this.http.patch<Website>(`website/${id}`, website);
	}

	deleteWebsite(id: string): Observable<void> {
		return this.http.delete<void>(`website/${id}`);
	}

	testScript(test: ScriptTestPayload): Observable<ScriptTestResult> {
		return this.http.post<ScriptTestResult>('website/test-script', test);
	}
}
