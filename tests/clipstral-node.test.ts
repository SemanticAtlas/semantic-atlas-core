import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClipstralProcess } from '../src/embed/clipstral-runtime/node.mjs';

const fixture = join(process.cwd(), 'tests/fixtures/clipstral-worker.mjs');

describe('Clipstral process transport', () => {
	it('exchanges text and images over the process and surfaces inference errors', async () => {
		const worker = new ClipstralProcess(process.execPath, fixture, []);
		try {
			expect((await worker.ready()).dims).toBe(1024);
			expect(await worker.embedText('text', 128)).toEqual([128]);
			expect(await worker.embedImage(new Uint8Array([1, 2, 3]))).toEqual([3]);
			await expect(worker.embedText('fail', 128)).rejects.toThrow('inference failed');
		} finally {
			worker.close();
		}
	});

	it('rejects a worker with the wrong identity or one that exits before starting', async () => {
		const wrong = new ClipstralProcess(process.execPath, fixture, ['bad-identity']);
		await expect(wrong.ready()).rejects.toThrow('identity');
		const exited = new ClipstralProcess(process.execPath, fixture, ['exit']);
		await expect(exited.ready()).rejects.toThrow('exited');
	});
});
