import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ClipstralEmbedder, CLIPSTRAL_MODEL, clipstralTokenizer } from '../../../dist/index.js';
import { ClipstralProcess } from './node.mjs';

const [python, modelDir, device] = process.argv.slice(2);
if (!python || !modelDir || !['cpu', 'mps', 'cuda'].includes(device)) {
	throw new Error('Expected Python path, model directory and cpu/mps/cuda device');
}
const args = ['--model-dir', modelDir, '--device', device, ...(device === 'mps' ? ['--mps-fallback'] : [])];
const worker = new ClipstralProcess(python, fileURLToPath(new URL('./worker.py', import.meta.url)), args);
process.on('SIGTERM', () => { worker.terminate(); process.exit(1); });
process.on('SIGINT', () => { worker.terminate(); process.exit(1); });

let embedder;
const send = (message) => { process.stdout.write(`${JSON.stringify(message)}\n`); };
try {
	for await (const line of createInterface({ input: process.stdin })) {
		let id = null;
		try {
			const request = JSON.parse(line);
			id = request.id;
			if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid request ID');
			switch (request.type) {
				case 'init': {
					await worker.ready();
					const countTokens = await clipstralTokenizer(await readFile(`${modelDir}/tokenizer.json`));
					const config = request.config;
					if (config.prefix?.query !== '' || config.prefix?.passage !== '') throw new Error('Clipstral does not use a prefix');
					embedder = new ClipstralEmbedder({ transport: worker, countTokens, chunk: config.chunk, titleWeight: config.titleWeight });
					send({ id, type: 'ready', dims: CLIPSTRAL_MODEL.dims, maxTokens: CLIPSTRAL_MODEL.maxTokens, threads: 1 });
					break;
				}
				case 'embedNotes': {
					if (!embedder || !Array.isArray(request.notes)) throw new Error('Clipstral is not ready or notes are invalid');
					await embedder.embedNotes(request.notes, (note) => {
						send({ id, type: 'note', note: {
							...note, vector: Array.from(note.vector),
							chunks: note.chunks.map((chunk) => ({ ...chunk, vector: Array.from(chunk.vector) })),
						} });
					}, (noteId, message) => send({ id, type: 'noteError', noteId, message }));
					send({ id, type: 'done' });
					break;
				}
				case 'embedQuery':
					if (!embedder || typeof request.text !== 'string') throw new Error('Clipstral is not ready or the query is invalid');
					send({ id, type: 'query', vector: Array.from(await embedder.embedQuery(request.text)) });
					break;
				case 'dispose':
					send({ id, type: 'done' });
					break;
				default:
					throw new Error('Unsupported request');
			}
		} catch (error) {
			send({ id, type: 'error', message: error instanceof Error ? error.message : String(error) });
		}
	}
} finally {
	worker.close();
}
