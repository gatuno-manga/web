import { decode } from 'blurhash';

class LRUCache<K, V> {
	private max: number;
	private cache: Map<K, V>;

	constructor(max = 500) {
		this.max = max;
		this.cache = new Map();
	}

	get(key: K): V | undefined {
		if (this.cache.has(key)) {
			const val = this.cache.get(key);
			if (val !== undefined) {
				// move to end to mark as recently used
				this.cache.delete(key);
				this.cache.set(key, val);
				return val;
			}
		}
		return undefined;
	}

	set(key: K, val: V) {
		if (this.cache.has(key)) {
			this.cache.delete(key);
		} else if (this.cache.size >= this.max) {
			// evict least recently used (first item)
			const firstKey = this.cache.keys().next().value;
			if (firstKey !== undefined) {
				this.cache.delete(firstKey);
			}
		}
		this.cache.set(key, val);
	}
}

// Global cache to prevent re-decoding the same blurhash multiple times.
// Com o lado maior limitado a 64px em decodeSize(), cada entrada custa no
// máximo 64*64*4 = 16KB, então 500 entradas ficam abaixo de ~8MB no pior caso.
const blurhashCache = new LRUCache<string, Uint8ClampedArray>(500);

/** RGBA pixels of a blurhash. Throws when the hash is not valid. */
export function blurhashPixels(
	hash: string,
	width: number,
	height: number,
	punch = 1,
): Uint8ClampedArray {
	const key = `${hash}-${width}-${height}-${punch}`;
	let pixels = blurhashCache.get(key);
	if (!pixels) {
		pixels = decode(hash, width, height, punch);
		blurhashCache.set(key, pixels);
	}
	return pixels;
}
