import { registerLocaleData } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import localePt from '@angular/common/locales/pt';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { MetaDataService } from '@core/services/browser/meta-data.service';
import {
	PublicUserBundle,
	PublicUserService,
} from '@features/user/services/public-user.service';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { PublicUserComponent } from './public-user.component';

registerLocaleData(localePt, 'pt-BR');

const USER = '0b6f7a52-3c1d-4e8f-9a2b-5d4c3e2f1a01';
const OTHER_USER = '0b6f7a52-3c1d-4e8f-9a2b-5d4c3e2f1a02';

const bundle = (userName: string): PublicUserBundle => ({
	profile: {
		id: USER,
		userName,
		name: 'Marina Costa',
		profileImageUrl: '',
		profileBannerUrl: '',
		createdAt: '2024-03-15T12:00:00Z',
	},
	collections: [],
	savedPages: [],
});

describe('PublicUserComponent', () => {
	let fixture: ComponentFixture<PublicUserComponent>;
	let element: HTMLElement;
	let load: jasmine.Spy<PublicUserService['getPublicUserBundle']>;
	let setMetaData: jasmine.Spy<MetaDataService['setMetaData']>;
	const params = new BehaviorSubject(convertToParamMap({ userId: USER }));

	beforeEach(() => {
		params.next(convertToParamMap({ userId: USER }));
		load = jasmine
			.createSpy('getPublicUserBundle')
			.and.returnValue(of(bundle('marina.le')));
		setMetaData = jasmine.createSpy('setMetaData');
		TestBed.configureTestingModule({
			imports: [SharedTestingModule],
			providers: [
				{ provide: ActivatedRoute, useValue: { paramMap: params } },
				{
					provide: PublicUserService,
					useValue: { getPublicUserBundle: load },
				},
				{ provide: MetaDataService, useValue: { setMetaData } },
			],
		});
	});

	const render = () => {
		fixture = TestBed.createComponent(PublicUserComponent);
		element = fixture.nativeElement;
		fixture.detectChanges();
	};
	const heading = () => element.querySelector('h1')?.textContent;
	const failWith = (status: number) =>
		load.and.returnValue(
			throwError(() => new HttpErrorResponse({ status })),
		);

	it('says so when the person shares nothing', () => {
		render();

		expect(element.querySelector('.since')?.textContent).toBe(
			'Membro desde março de 2024',
		);
		expect(
			[...element.querySelectorAll('.empty')].map(
				(node) => node.textContent,
			),
		).toEqual(['Nenhuma coleção pública.', 'Nenhuma página pública.']);
	});

	it('leads to the collections through their owner', () => {
		load.and.returnValue(
			of({
				...bundle('marina.le'),
				collections: [
					{ id: 'c1', title: 'Terror', bookCount: 2, covers: [] },
				],
			}),
		);
		render();

		// Without the owner that page has no way to find the collection.
		expect(
			element
				.querySelector('app-collection-card a')
				?.getAttribute('href'),
		).toBe(`/collection/c1?owner=${USER}`);
	});

	for (const status of [400, 404]) {
		it(`tells that the profile does not exist on ${status}`, () => {
			failWith(status);
			render();

			expect(heading()).toBe('Perfil não encontrado');
			// The server answers 200, so this is what keeps it out of searches.
			expect(setMetaData).toHaveBeenCalledWith(
				jasmine.objectContaining({ robots: 'noindex' }),
			);
		});
	}

	for (const userId of ['../../x', `${USER}/../../x`, 'marina']) {
		it(`asks the API for nothing when the id is ${userId}`, () => {
			params.next(convertToParamMap({ userId }));
			render();

			// In the path of the request, it would reach another endpoint.
			expect(load).not.toHaveBeenCalled();
			expect(heading()).toBe('Perfil não encontrado');
		});
	}

	for (const status of [0, 403, 500]) {
		it(`does not call the profile missing on ${status}, and tries again`, () => {
			failWith(status);
			render();
			expect(heading()).toBe('Não foi possível carregar o perfil');

			const answer = new Subject<PublicUserBundle>();
			load.and.returnValue(answer);
			element.querySelector('button')?.click();
			fixture.detectChanges();
			expect(element.querySelector('[role=status]')).not.toBeNull();

			answer.next(bundle('marina.le'));
			fixture.detectChanges();
			expect(heading()).toBe('marina.le');
		});
	}

	it('drops the answer of the profile that was left', () => {
		const left = new Subject<PublicUserBundle>();
		load.and.callFake((userId) =>
			userId === USER ? left : of(bundle('outra.pessoa')),
		);
		render();

		params.next(convertToParamMap({ userId: OTHER_USER }));
		left.next(bundle('marina.le'));
		fixture.detectChanges();

		expect(heading()).toBe('outra.pessoa');
	});
});
