import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { LiquidBlurhashComponent } from './liquid-blurhash.component';

describe('LiquidBlurhashComponent', () => {
	const HASH = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj';
	let fixture: ComponentFixture<LiquidBlurhashComponent>;
	let revealed: Mock;
	let image: HTMLImageElement;

	const wait = (ms: number) =>
		new Promise((resolve) => setTimeout(resolve, ms));
	const pixels = () => {
		const canvas = fixture.nativeElement.querySelector('canvas');
		return canvas
			.getContext('2d')
			.getImageData(0, 0, canvas.width, canvas.height).data;
	};
	const render = (hash = HASH) => {
		fixture = TestBed.createComponent(LiquidBlurhashComponent);
		const host: HTMLElement = fixture.nativeElement;
		host.style.cssText = 'display:block;width:40px;height:60px';
		document.body.append(host);
		fixture.componentRef.setInput('hash', hash);
		fixture.componentInstance.revealed.subscribe(revealed);
		fixture.detectChanges();
	};
	const load = () => {
		fixture.componentRef.setInput('image', image);
		fixture.detectChanges();
	};

	beforeAll(async () => {
		const red = document.createElement('canvas');
		red.width = 4;
		red.height = 6;
		const context = red.getContext('2d') as CanvasRenderingContext2D;
		context.fillStyle = 'rgb(255 0 0)';
		context.fillRect(0, 0, 4, 6);
		image = new Image();
		image.src = red.toDataURL();
		await image.decode();
	});

	beforeEach(() => {
		revealed = vi.fn().mockName('revealed');
	});

	afterEach(() => fixture.nativeElement.remove());

	it('flows while waiting', async () => {
		render();
		const before = pixels();
		await wait(400);

		expect(pixels()).not.toEqual(before);
		expect(revealed).not.toHaveBeenCalled();
	});

	it('ends as the image, and only then says that it is done', async () => {
		render();
		await wait(200);
		load();
		await wait(100);
		expect(revealed).not.toHaveBeenCalled();

		await wait(1000);

		expect(revealed).toHaveBeenCalledTimes(1);
		const [r, g, b] = pixels().subarray(pixels().length / 2);
		expect(r).toBeGreaterThan(245);
		expect(g + b).toBeLessThan(20);
	});

	it('does not delay an image that arrives at once', async () => {
		render();
		load();
		await wait(100);

		expect(revealed).toHaveBeenCalledTimes(1);
	});

	it('does not hold the image back when the hash is broken', async () => {
		render('quebrado');
		await wait(200);
		load();
		await wait(100);

		expect(revealed).toHaveBeenCalledTimes(1);
	});

	it('stops when the image is not coming', async () => {
		render();
		fixture.componentRef.setInput('still', true);
		fixture.detectChanges();
		const before = pixels();
		await wait(200);

		expect(pixels()).toEqual(before);
	});
});
