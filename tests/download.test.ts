import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { MODELS, downloadAsset, sha256Hex, type ChunkStore, type ModelAsset, type RangeTransport } from '../src/models/download';

const bytes = (n: number, seed = 1): Uint8Array => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);
const assetOf = (data: Uint8Array, name = 'f.bin'): ModelAsset => ({
	name,
	url: `https://example.test/${name}`,
	size: data.length,
	sha256: createHash('sha256').update(data).digest('hex'),
});

/** Serves `data` with HTTP Range, recording the requested ranges. */
const server = (data: Uint8Array, behaviour: { ignoreRange?: boolean; failAt?: number } = {}) => {
	const calls: [number, number][] = [];
	const transport: RangeTransport = async (_url, range) => {
		calls.push([range.start, range.end]);
		if (behaviour.failAt !== undefined && calls.length === behaviour.failAt) throw new Error('network down');
		if (behaviour.ignoreRange) return { status: 200, bytes: data.slice().buffer };
		return { status: 206, bytes: data.slice(range.start, range.end + 1).buffer };
	};
	return { transport, calls };
};

const memoryStore = (): ChunkStore & { saved: Map<number, Uint8Array> } => {
	const saved = new Map<number, Uint8Array>();
	return {
		saved,
		load: async (_sha, i) => saved.get(i) ?? null,
		save: async (_sha, i, chunk) => {
			saved.set(i, chunk);
		},
		clear: async () => {
			saved.clear();
		},
	};
};

describe('sha256Hex', () => {
	it('matches Node crypto', async () => {
		const data = bytes(1000);
		expect(await sha256Hex(data)).toBe(createHash('sha256').update(data).digest('hex'));
	});
});

describe('downloadAsset', () => {
	it('downloads in ranges, reports progress and checks the SHA-256', async () => {
		const data = bytes(10_000);
		const { transport, calls } = server(data);
		const progress = vi.fn();
		const got = await downloadAsset(assetOf(data), transport, { chunkBytes: 3000, store: memoryStore(), onProgress: progress });
		expect(got).toEqual(data);
		expect(calls).toEqual([
			[0, 2999],
			[3000, 5999],
			[6000, 8999],
			[9000, 9999],
		]);
		expect(progress).toHaveBeenLastCalledWith(10_000, 10_000);
	});

	it('resumes from the chunks already stored, after an interruption', async () => {
		const data = bytes(10_000);
		const store = memoryStore();
		const first = server(data, { failAt: 3 });
		await expect(downloadAsset(assetOf(data), first.transport, { chunkBytes: 3000, store })).rejects.toThrow('network down');
		expect(store.saved.size).toBe(2);
		const second = server(data);
		const got = await downloadAsset(assetOf(data), second.transport, { chunkBytes: 3000, store });
		expect(got).toEqual(data);
		expect(second.calls).toEqual([
			[6000, 8999],
			[9000, 9999],
		]);
	});

	it('rejects a file whose SHA-256 differs, and forgets its chunks', async () => {
		const data = bytes(5000);
		const store = memoryStore();
		const wrong = { ...assetOf(data), sha256: '0'.repeat(64) };
		await expect(downloadAsset(wrong, server(data).transport, { chunkBytes: 2000, store })).rejects.toThrow(/SHA-256/);
		expect(store.saved.size).toBe(0);
	});

	it('copes with a server that ignores Range by taking the whole file at once', async () => {
		const data = bytes(5000);
		const { transport, calls } = server(data, { ignoreRange: true });
		const got = await downloadAsset(assetOf(data), transport, { chunkBytes: 2000, store: memoryStore() });
		expect(got).toEqual(data);
		expect(calls.length).toBe(1);
	});

	it('rejects a chunk of the wrong length', async () => {
		const data = bytes(5000);
		const transport: RangeTransport = async () => ({ status: 206, bytes: new ArrayBuffer(10) });
		await expect(downloadAsset(assetOf(data), transport, { chunkBytes: 2000, store: memoryStore() })).rejects.toThrow(/length/);
	});

	it('can be cancelled', async () => {
		const data = bytes(10_000);
		const controller = new AbortController();
		const { transport } = server(data);
		const slow: RangeTransport = async (url, range) => {
			controller.abort();
			return transport(url, range);
		};
		await expect(downloadAsset(assetOf(data), slow, { chunkBytes: 3000, store: memoryStore(), signal: controller.signal })).rejects.toThrow(/cancel/i);
	});
});

describe('MODELS', () => {
	it('pins the default model to its release, with sizes and SHA-256', () => {
		const m = MODELS['granite-r2-q8_0'];
		expect(m.assets.weights.url).toBe('https://github.com/SemanticAtlas/semantic-atlas-models/releases/download/granite-r2-q8_0-v1/granite-r2-q8_0.gguf');
		expect(m.assets.weights.sha256).toBe('719ab1b32b70af994c03e0761f9be8f6034124ddeec8cfe8ac12f79d131caf29');
		expect(m.assets.weights.size).toBe(103565952);
		expect(m.totalBytes).toBe(103565952 + 25301672 + 1216);
		for (const a of Object.values(m.assets)) expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
	});
});
