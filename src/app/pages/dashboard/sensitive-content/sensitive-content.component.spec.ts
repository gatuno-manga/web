import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotificationService } from '@core/services/notification/notification.service';
import { SensitiveContentService } from '@features/books/services/sensitive-content.service';
import { SensitiveContentResponse } from '@models/book.models';
import { SharedTestingModule } from '@testing/shared-testing.module';
import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { SensitiveContentComponent } from './sensitive-content.component';

const category = (name: string, weight: number): SensitiveContentResponse => ({
	id: name,
	name,
	weight,
});

describe('SensitiveContentComponent', () => {
	let fixture: ComponentFixture<SensitiveContentComponent>;
	let component: SensitiveContentComponent;
	let service: MockedObject<SensitiveContentService>;
	let notifications: NotificationService;

	const root = () => fixture.nativeElement as HTMLElement;
	const names = () =>
		Array.from(root().querySelectorAll('.name'), (item) =>
			item.textContent?.trim(),
		);
	const click = (label: string) => {
		const button = Array.from(root().querySelectorAll('button')).find(
			(item) =>
				item.textContent?.trim() === label ||
				item.getAttribute('aria-label') === label,
		);
		if (!button) throw new Error(`no button "${label}"`);
		button.click();
		fixture.detectChanges();
	};
	const drop = (previousIndex: number, currentIndex: number) => {
		component.reorder({
			previousIndex,
			currentIndex,
		} as CdkDragDrop<unknown>);
		fixture.detectChanges();
	};

	beforeEach(() => {
		service = {
			fetchSensitiveContent: vi
				.fn()
				.mockName('SensitiveContentService.fetchSensitiveContent'),
			createSensitiveContent: vi
				.fn()
				.mockName('SensitiveContentService.createSensitiveContent'),
			deleteSensitiveContent: vi
				.fn()
				.mockName('SensitiveContentService.deleteSensitiveContent'),
			updateSensitiveContentBatch: vi
				.fn()
				.mockName(
					'SensitiveContentService.updateSensitiveContentBatch',
				),
		} as unknown as MockedObject<SensitiveContentService>;
		service.fetchSensitiveContent.mockImplementation(() =>
			of([
				category('Violência', 1),
				category('Nudez', 2),
				category('Gore', 5),
			]),
		);
		service.updateSensitiveContentBatch.mockReturnValue(of(undefined));
		service.deleteSensitiveContent.mockReturnValue(of(undefined));
		TestBed.configureTestingModule({
			imports: [SensitiveContentComponent, SharedTestingModule],
			providers: [
				{ provide: SensitiveContentService, useValue: service },
			],
		});
		notifications = TestBed.inject(NotificationService);
		fixture = TestBed.createComponent(SensitiveContentComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});

	it('puts the heaviest category in the first position', () => {
		expect(names()).toEqual(['Gore', 'Nudez', 'Violência']);
	});

	it('only sends the new name when the position stays, so no weight changes', () => {
		click('Editar Gore');
		component.form.controls.name.setValue('Gore extremo');

		click('Salvar');

		expect(service.updateSensitiveContentBatch).toHaveBeenCalledTimes(1);

		expect(service.updateSensitiveContentBatch).toHaveBeenCalledWith([
			{ id: 'Gore', name: 'Gore extremo', weight: 5 },
		]);
		expect(names()).toEqual(['Gore extremo', 'Nudez', 'Violência']);
	});

	it('moves the others too, so two categories never share a weight', () => {
		click('Editar Violência');
		component.form.controls.position.setValue('1');

		click('Salvar');

		expect(names()).toEqual(['Violência', 'Gore', 'Nudez']);
		expect(service.updateSensitiveContentBatch).toHaveBeenCalledTimes(1);
		expect(service.updateSensitiveContentBatch).toHaveBeenCalledWith([
			{ id: 'Violência', name: 'Violência', weight: 3 },
			{ id: 'Gore', name: 'Gore', weight: 2 },
			{ id: 'Nudez', name: 'Nudez', weight: 1 },
		]);
	});

	it('goes back to the order of the API when a drag is not saved', () => {
		service.updateSensitiveContentBatch.mockReturnValue(
			throwError(() => new Error('offline')),
		);
		const error = vi
			.spyOn(notifications, 'error')
			.mockReturnValue(undefined as never);

		drop(0, 2);

		expect(error).toHaveBeenCalled();
		expect(names()).toEqual(['Gore', 'Nudez', 'Violência']);
	});

	it('creates a category above every weight in use', () => {
		service.createSensitiveContent.mockReturnValue(
			of(category('Drogas', 6)),
		);
		click('Nova categoria');
		component.form.controls.name.setValue(' Drogas ');

		click('Salvar');

		expect(service.createSensitiveContent).toHaveBeenCalledTimes(1);

		expect(service.createSensitiveContent).toHaveBeenCalledWith(
			'Drogas',
			6,
		);
		expect(names()).toEqual(['Drogas', 'Gore', 'Nudez', 'Violência']);
	});

	it('does not repeat a category that the API already had under that name', () => {
		service.createSensitiveContent.mockReturnValue(of(category('Gore', 5)));
		const info = vi
			.spyOn(notifications, 'info')
			.mockReturnValue(undefined as never);
		click('Nova categoria');
		component.form.controls.name.setValue('Sangue');

		click('Salvar');

		expect(names()).toEqual(['Gore', 'Nudez', 'Violência']);
		expect(info).toHaveBeenCalledTimes(1);
		expect(info).toHaveBeenCalledWith('“Sangue” já existe em “Gore”.');
	});

	it('deletes only after the confirmation', () => {
		click('Excluir Nudez');
		expect(service.deleteSensitiveContent).not.toHaveBeenCalled();

		notifications
			.modal()
			?.buttons?.find(({ label }) => label === 'Excluir')
			?.callback?.();
		fixture.detectChanges();

		expect(service.deleteSensitiveContent).toHaveBeenCalledTimes(1);

		expect(service.deleteSensitiveContent).toHaveBeenCalledWith('Nudez');
		expect(names()).toEqual(['Gore', 'Violência']);
	});
});
