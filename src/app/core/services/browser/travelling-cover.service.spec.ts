import { TestBed } from '@angular/core/testing';
import { TravellingCoverService } from './travelling-cover.service';

describe('TravellingCoverService', () => {
	let service: TravellingCoverService;
	let card: HTMLElement;
	let finish: () => void;
	let finished: Promise<void>;
	const name = () => card.style.viewTransitionName;

	beforeEach(() => {
		service = TestBed.inject(TravellingCoverService);
		card = document.createElement('div');
		document.body.append(card);
		finished = new Promise((resolve) => {
			finish = resolve;
		});
	});

	afterEach(() => card.remove());

	it('joins the card to the page of its book, only while it moves', async () => {
		service.choose('b1', card);
		service.travel(['books', 'b1'], finished);
		expect(name()).toBe('book-cover');
		expect(service.moving()).toBeTrue();

		finish();
		await finished;
		await Promise.resolve();

		expect(name()).toBe('');
		expect(service.moving()).toBeFalse();
		expect(service.arrived()?.bookId).toBe('b1');
	});

	it('leaves the card alone when another page is opened', () => {
		service.choose('b1', card);
		service.travel(['books', 'b2'], finished);

		expect(name()).toBe('');
		expect(service.moving()).toBeFalse();
	});

	it('takes the picture of the card, unless its address dies with the list', async () => {
		const picture = document.createElement('canvas');
		picture.width = picture.height = 1;
		const blob = await new Promise<Blob | null>((r) => picture.toBlob(r));
		const temporary = URL.createObjectURL(blob as Blob);
		const image = document.createElement('img');
		image.className = 'cover-image';
		card.append(image);

		image.src = picture.toDataURL();
		await image.decode();
		service.choose('b1', card);
		service.travel(['books', 'b1'], finished);
		expect(service.arrived()?.image).toBe(image.src);

		image.src = temporary;
		await image.decode();
		service.choose('b1', card);
		service.travel(['books', 'b1'], finished);
		expect(service.arrived()?.image).toBeNull();
		URL.revokeObjectURL(temporary);
	});

	it('does not reuse the cover of an earlier visit', () => {
		service.choose('b1', card);
		service.travel(['books', 'b1'], finished);
		service.travel(['library'], finished);

		expect(service.arrived()).toBeNull();
	});
});
