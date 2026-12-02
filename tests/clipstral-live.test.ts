import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ClipstralProcess } from '../src/embed/clipstral-runtime/node.mjs';
import { ClipstralEmbedder, clipstralTokenizer } from '../src/embed/clipstral';
import type { NoteInput } from '../src/model/contract';
import { CLIPSTRAL_MODEL } from '../src/models/download';
import { SemanticIndex } from '../src/semantic/index';
import { openIndexStore } from '../src/store/idb';

const modelDir = process.env.SEMANTIC_ATLAS_CLIPSTRAL_MODEL;
const python = process.env.SEMANTIC_ATLAS_CLIPSTRAL_PYTHON;
const images = process.env.SEMANTIC_ATLAS_CLIPSTRAL_IMAGES;
const note = (id: string, title: string, text: string): NoteInput => ({
	id, title, aliases: [], folder: '', tags: [], dates: {}, properties: {}, text,
	sections: [{ kind: 'paragraph', start: 0, end: text.length }], linkSpans: [],
});

describe.skipIf(!modelDir || !python || !images)('Clipstral local backend (real pinned model)', () => {
	it('indexes and searches notes and compares image and text vectors', async () => {
		const worker = new ClipstralProcess(python!, join(process.cwd(), 'src/embed/clipstral-runtime/worker.py'), [
			'--model-dir', modelDir!, '--device', process.env.SEMANTIC_ATLAS_CLIPSTRAL_DEVICE ?? 'cpu', '--image-size', '224',
			...(process.env.SEMANTIC_ATLAS_CLIPSTRAL_DEVICE === 'mps' ? ['--mps-fallback'] : []),
		]);
		try {
			expect((await worker.ready()).revision).toBe('bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff');
			const embedder = new ClipstralEmbedder({
				transport: worker,
				countTokens: await clipstralTokenizer(readFileSync(join(modelDir!, 'tokenizer.json'))),
				chunk: { maxTokens: 128, overlapTokens: 0, minTokens: 1 },
				titleWeight: 0.2,
			});
			const index = await SemanticIndex.open({
				embedder, store: await openIndexStore('clipstral-real', new IDBFactory()), spec: CLIPSTRAL_MODEL,
				settings: { maxChunkTokens: 128, overlapTokens: 0, minTokens: 1 }, centring: 'none',
			});
			try {
				await index.update([
					note('fr', 'Photosynthèse', 'Les plantes utilisent la lumière pour produire leur énergie.'),
					note('en', 'Photosynthesis', 'Plants use sunlight to produce energy.'),
					note('bread', 'Baking bread', 'Flour and yeast are baked in an oven.'),
				]);
				expect(index.related('fr', 1)[0]?.id).toBe('en');
				expect((await index.search('photosynthesis plants light', 3))[0]?.id).toBe('en');
				const lemur = await embedder.embedImage(readFileSync(join(images!, 'image_02.jpg')));
				const windmill = await embedder.embedImage(readFileSync(join(images!, 'image_00.jpg')));
				const query = await embedder.embedQuery('lemurs in a tree');
				const dot = (a: Float32Array, b: Float32Array): number => a.reduce((s, x, i) => s + x * b[i]!, 0);
				expect(dot(query, lemur)).toBeGreaterThan(dot(query, windmill));
			} finally {
				index.close();
			}
		} finally {
			worker.close();
		}
	}, 180_000);
});
