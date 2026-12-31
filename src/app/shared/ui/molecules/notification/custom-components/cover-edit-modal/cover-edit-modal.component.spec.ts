import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Cover } from '@models/book.models';
import {
	CoverEditModalComponent,
	CoverEditSaveEvent,
} from './cover-edit-modal.component';

describe('CoverEditModalComponent', () => {
	let component: CoverEditModalComponent;
	let fixture: ComponentFixture<CoverEditModalComponent>;

	const mockCover: Cover = {
		id: '123',
		title: 'Test Cover',
		url: 'https://example.com/cover.jpg',
		selected: false,
	};

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [CoverEditModalComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(CoverEditModalComponent);
		component = fixture.componentInstance;
		fixture.componentRef.setInput('cover', mockCover);
		fixture.detectChanges();
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('should initialize with cover data on init', () => {
		component.ngOnInit();

		expect(component.editedTitle()).toBe(mockCover.title);
		expect(component.previewUrl()).toBe(mockCover.url);
	});

	it('should update on cover changes', () => {
		const newCover: Cover = {
			id: '456',
			title: 'New Cover',
			url: 'https://example.com/new-cover.jpg',
			selected: false,
		};

		component.ngOnChanges({
			cover: {
				currentValue: newCover,
				previousValue: mockCover,
				firstChange: false,
				isFirstChange: () => false,
			},
		});
		fixture.componentRef.setInput('cover', newCover);
		component.ngOnChanges({
			cover: {
				currentValue: newCover,
				previousValue: mockCover,
				firstChange: false,
				isFirstChange: () => false,
			},
		});

		expect(component.editedTitle()).toBe(newCover.title);
		expect(component.previewUrl()).toBe(newCover.url);
	});

	it('should compute hasImage correctly', () => {
		component.previewUrl.set('https://example.com/image.jpg');
		expect(component.hasImage()).toBe(true);

		component.previewUrl.set(null);
		expect(component.hasImage()).toBe(false);
	});

	it('should call close with save data on save', () => {
		const closeSpy = vi.fn().mockName('close');
		fixture.componentRef.setInput('close', closeSpy);
		component.editedTitle.set('Updated Title');

		component.onSave();

		expect(closeSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				id: mockCover.id,
				title: 'Updated Title',
				file: undefined,
			}),
		);
	});

	it('says that it was saved before the dialog closes', async () => {
		let confirmation: Promise<void> | undefined;
		fixture.componentRef.setInput('close', (result: CoverEditSaveEvent) => {
			confirmation = result.onSaved?.();
			return confirmation;
		});

		const saving = component.onSave();
		fixture.detectChanges();

		expect(fixture.nativeElement.textContent).toContain('Salvo');
		await saving;
	});

	it('should call close with null on cancel', () => {
		const closeSpy = vi.fn().mockName('close');
		fixture.componentRef.setInput('close', closeSpy);

		component.onCancel();

		expect(closeSpy).toHaveBeenCalledWith(null);
	});

	it('should handle file selection', () => {
		const mockFile = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
		const mockEvent = {
			target: {
				files: [mockFile],
			},
		} as unknown as Event;

		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-url');

		component.onFileSelected(mockEvent);

		expect(component.selectedFile()).toBe(mockFile);
	});

	describe('preview of the chosen file', () => {
		let live: Set<string>;
		const choose = () =>
			component.onFileSelected({
				target: { files: [new File(['x'], 'x.webp')] },
			} as unknown as Event);

		beforeEach(() => {
			live = new Set();
			vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
				const url = `blob:preview-${live.size}-${Math.random()}`;
				live.add(url);
				return url;
			});
			vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
				live.delete(url);
			});
		});

		it('should be freed when another file takes its place', () => {
			choose();
			choose();

			expect([...live]).toEqual([component.previewUrl() as string]);
		});

		it('should be freed when the modal shows another cover', () => {
			choose();
			fixture.componentRef.setInput('cover', { ...mockCover, id: '456' });
			fixture.detectChanges();

			expect(component.previewUrl()).toBe(mockCover.url);
			expect(live.size).toBe(0);
		});

		it('should last until the modal closes after saving', () => {
			fixture.componentRef.setInput('close', () => undefined);
			choose();

			component.onSave();
			expect(live.size).toBe(1);

			fixture.destroy();
			expect(live.size).toBe(0);
		});

		it('should be freed when the modal closes without an answer', () => {
			choose();
			fixture.destroy();

			expect(live.size).toBe(0);
		});

		it('should be freed on cancel', () => {
			fixture.componentRef.setInput('close', () => fixture.destroy());
			choose();
			component.onCancel();

			expect(live.size).toBe(0);
		});
	});

	it('should trigger file input click', () => {
		const mockInput = {
			click: vi.fn().mockName('click'),
		} as unknown as HTMLInputElement;

		component.triggerFileInput(mockInput);

		expect(mockInput.click).toHaveBeenCalled();
	});
});
