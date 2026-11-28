import { describe, expect, it } from 'vitest';
import { truncateVector } from '../src/embed/session';
import { MODELS } from '../src/models/download';

describe('truncateVector (Matryoshka models)', () => {
	it('keeps the first dimensions and normalises them', () => {
		const v = truncateVector(Float32Array.from([3, 4, 12]), 2);
		expect([...v]).toEqual([0.6000000238418579, 0.800000011920929]);
	});
	it('leaves the vector as it is without a smaller size', () => {
		const v = Float32Array.from([1, 0]);
		expect(truncateVector(v, undefined)).toBe(v);
		expect(truncateVector(v, 4)).toBe(v);
	});
});

describe('models', () => {
	it('pins Qwen3 to official files of Hugging Face, by commit and SHA-256, at 512 dimensions', () => {
		const q = MODELS['qwen3-0.6b-q8_0'];
		expect(q.modelType).toBe('qwen3');
		expect(q.dims).toBe(512);
		expect(q.outputDims).toBe(512);
		expect(q.pooling).toBe('last');
		expect(q.prefix.query).toMatch(/^Instruct: .*\nQuery: $/s);
		expect(q.prefix.passage).toBe('');
		for (const a of Object.values(q.assets)) {
			expect(a.url).toMatch(/^https:\/\/huggingface\.co\/Qwen\/Qwen3-Embedding-0\.6B(-GGUF)?\/resolve\/[0-9a-f]{40}\//);
			expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
		}
		expect(q.totalBytes).toBe(639150592 + 11423705 + 727);
	});
});
