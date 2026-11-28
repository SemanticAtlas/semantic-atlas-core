import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createAtlas } from '../src/index';

const wasm = readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm'));

describe('createAtlas', () => {
	it('loads the engine from its bytes, without network access', async () => {
		const atlas = await createAtlas(wasm);
		expect(atlas.engineAbiVersion).toBe(1);
	});

	it('accepts an already compiled module', async () => {
		const atlas = await createAtlas(await WebAssembly.compile(wasm));
		expect(atlas.engineAbiVersion).toBe(1);
	});

	it('exposes the seeded generator of the engine', async () => {
		const atlas = await createAtlas(wasm);
		expect(Array.from(atlas.randomSequence(42, 2))).toEqual([660444221, 3652823732]);
	});
});
