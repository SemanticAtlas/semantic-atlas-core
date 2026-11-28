import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createEmbeddingSession, titleText } from '../src/embed/session';
import type { NoteInput } from '../src/model/contract';

// Real model files (not in the repository): SEMANTIC_ATLAS_MODELS/granite-r2, or the engine's
// prepared models next to this checkout. The test is skipped when they are absent (CI).
const dir = [process.env.SEMANTIC_ATLAS_MODELS, join(homedir(), 'git/github/s-celles/semantic-atlas-engine/target/models')]
	.filter((d): d is string => !!d)
	.map((d) => join(d, 'granite-r2'))
	.find((d) => existsSync(join(d, 'model-q8_0.gguf')));

const note = (id: string, title: string, text: string): NoteInput => ({
	id,
	title,
	aliases: [],
	folder: '',
	tags: [],
	dates: {},
	properties: {},
	text,
	sections: [{ kind: 'paragraph', start: 0, end: text.length }],
	linkSpans: [],
});

describe('titleText', () => {
	it('adds the aliases in brackets', () => {
		expect(titleText({ title: 'Photosynthèse', aliases: ['Photosynthesis'] })).toBe('Photosynthèse (Photosynthesis)');
		expect(titleText({ title: 'Jazz', aliases: [] })).toBe('Jazz');
	});
});

describe.skipIf(!dir)('embedding session (granite-r2, real model)', () => {
	const config = () => ({
		embedWasm: readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/embed.wasm')),
		weights: new Uint8Array(readFileSync(join(dir!, 'model-q8_0.gguf'))),
		tokenizerJson: readFileSync(join(dir!, 'tokenizer.json'), 'utf8'),
		prefix: { query: '', passage: '' },
		chunk: { maxTokens: 256, overlapTokens: 32, minTokens: 4 },
		titleWeight: 0.2,
	});

	it('embeds notes into normalised vectors, and similar notes are closer, across languages', async () => {
		const session = await createEmbeddingSession(config());
		expect(session.dims).toBe(384);
		const a = session.embedNote(note('a.md', 'Photosynthèse', 'La photosynthèse transforme la lumière du soleil en énergie chimique dans les chloroplastes des plantes.'));
		const b = session.embedNote(note('b.md', 'Photosynthesis', 'Photosynthesis converts sunlight into chemical energy inside plant chloroplasts.'));
		const c = session.embedNote(note('c.md', 'Bebop', 'Le bebop est un style de jazz aux tempos rapides et aux harmonies complexes.'));
		const dot = (x: Float32Array, y: Float32Array) => x.reduce((s, v, i) => s + v * y[i]!, 0);
		expect(dot(a.vector, a.vector)).toBeCloseTo(1, 4);
		expect(a.chunks.length).toBe(1);
		expect(dot(a.vector, b.vector)).toBeGreaterThan(dot(a.vector, c.vector) + 0.1);
		const q = session.embedQuery('énergie des plantes et lumière');
		expect(dot(q, a.vector)).toBeGreaterThan(dot(q, c.vector));
		session.dispose();
		expect(() => session.embedQuery('x')).toThrow(/disposed/);
	}, 60_000);

	it('cuts long notes into several chunks within the budget', async () => {
		const session = await createEmbeddingSession(config());
		const long = Array.from({ length: 80 }, (_, i) => `Phrase numéro ${i} sur les étoiles et les galaxies lointaines.`).join(' ');
		const r = session.embedNote(note('l.md', 'Astronomie', long));
		expect(r.chunks.length).toBeGreaterThan(2);
		expect(r.truncatedChunks).toBe(0);
		for (const c of r.chunks) expect(c.tokens).toBeLessThanOrEqual(256);
		session.dispose();
	}, 60_000);

	it('gives the same vectors with kernel threads (embed-mt.wasm)', async () => {
		const workers: Worker[] = [];
		const spawn = (start: unknown): void => {
			const w = new Worker(new URL('./fixtures/embed-thread.mjs', import.meta.url));
			workers.push(w);
			w.postMessage(start);
		};
		const mt = await createEmbeddingSession(
			{ ...config(), embedWasm: readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/embed-mt.wasm')), threads: { helpers: 2 } },
			{ spawn },
		);
		expect(mt.threads).toBe(2);
		const one = await createEmbeddingSession(config());
		expect(one.threads).toBe(0);
		const n = note('j.md', 'Jazz', 'Le bebop est un style de jazz né au milieu des années 1940. '.repeat(12));
		expect(mt.embedNote(n).vector).toEqual(one.embedNote(n).vector);
		expect(mt.embedQuery('jazz')).toEqual(one.embedQuery('jazz'));
		mt.dispose();
		one.dispose();
		await Promise.all(workers.map((w) => w.terminate()));
	}, 120_000);
});
