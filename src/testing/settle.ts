import { ComponentFixture } from '@angular/core/testing';

/** `whenStable` alone does not wait for the promises a component starts. */
export async function settle(fixture: ComponentFixture<unknown>) {
	await new Promise((resolve) => setTimeout(resolve));
	await fixture.whenStable();
	fixture.detectChanges();
}
