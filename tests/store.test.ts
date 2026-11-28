import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { INDEX_FORMAT_VERSION, deleteAllData, openIndexStore, openModelStore, type NoteRecord } from '../src/store/idb';

const record = (id: string, hash = 'h'): NoteRecord => ({
	id,
	hash,
	title: id,
	vector: Float32Array.of(0.6, 0.8),
	chunks: [{ start: 0, end: 5, headings: ['A'], tokens: 3, vector: Float32Array.of(1, 0) }],
});

describe('model store', () => {
	it('keeps download ranges per file and forgets them on clear', async () => {
		const store = await openModelStore(new IDBFactory());
		await store.save('abc', 0, Uint8Array.of(1, 2));
		await store.save('abc', 1, Uint8Array.of(3));
		await store.save('def', 0, Uint8Array.of(9));
		expect(await store.load('abc', 1)).toEqual(Uint8Array.of(3));
		await store.clear('abc');
		expect(await store.load('abc', 0)).toBeNull();
		expect(await store.load('def', 0)).toEqual(Uint8Array.of(9));
		store.close();
	});

	it('stores complete files by SHA-256 and lists them', async () => {
		const store = await openModelStore(new IDBFactory());
		await store.putFile('s1', 'model.gguf', Uint8Array.of(1, 2, 3));
		expect(await store.getFile('s1')).toEqual(Uint8Array.of(1, 2, 3));
		expect(await store.listFiles()).toEqual([{ sha256: 's1', name: 'model.gguf', size: 3 }]);
		await store.deleteFile('s1');
		expect(await store.getFile('s1')).toBeNull();
		store.close();
	});
});

describe('index store', () => {
	it('keeps one database per vault', async () => {
		const factory = new IDBFactory();
		const a = await openIndexStore('vault-a', factory);
		const b = await openIndexStore('vault-b', factory);
		await a.putNotes([record('x.md')]);
		expect(await b.getNote('x.md')).toBeNull();
		expect((await a.getNote('x.md'))?.vector).toEqual(Float32Array.of(0.6, 0.8));
		a.close();
		b.close();
	});

	it('stores, lists and deletes note records, with their chunk vectors', async () => {
		const store = await openIndexStore('v', new IDBFactory());
		await store.putNotes([record('a.md'), record('b.md'), record('c.md')]);
		await store.deleteNotes(['b.md']);
		const all = await store.allNotes();
		expect(all.map((r) => r.id)).toEqual(['a.md', 'c.md']);
		expect(all[0]!.chunks[0]!.vector).toEqual(Float32Array.of(1, 0));
		expect(await store.hashes()).toEqual(new Map([['a.md', 'h'], ['c.md', 'h']]));
		store.close();
	});

	it('records which model and format built the index', async () => {
		const store = await openIndexStore('v', new IDBFactory());
		expect(await store.meta()).toBeNull();
		await store.setMeta({ formatVersion: INDEX_FORMAT_VERSION, modelId: 'granite-r2-q8_0', modelSha256: 'abc', settingsHash: 's' });
		expect(await store.meta()).toEqual({ formatVersion: INDEX_FORMAT_VERSION, modelId: 'granite-r2-q8_0', modelSha256: 'abc', settingsHash: 's' });
		await store.clear();
		expect(await store.meta()).toBeNull();
		expect(await store.allNotes()).toEqual([]);
		store.close();
	});

	it('deleteAllData removes the vault index, and the models only when asked', async () => {
		const factory = new IDBFactory();
		const index = await openIndexStore('v', factory);
		await index.putNotes([record('a.md')]);
		index.close();
		const models = await openModelStore(factory);
		await models.putFile('s', 'm', Uint8Array.of(1));
		models.close();

		await deleteAllData('v', factory, { models: false });
		const index2 = await openIndexStore('v', factory);
		expect(await index2.allNotes()).toEqual([]);
		index2.close();
		const models2 = await openModelStore(factory);
		expect(await models2.getFile('s')).toEqual(Uint8Array.of(1));
		models2.close();

		await deleteAllData('v', factory, { models: true });
		const models3 = await openModelStore(factory);
		expect(await models3.listFiles()).toEqual([]);
		models3.close();
	});
});

describe('analysis snapshot', () => {
	it('keeps the last analysis of the vault, and an index database of version 1 is upgraded', async () => {
		const factory = new IDBFactory();
		// A database created by the previous format (version 1, without the analysis store).
		await new Promise<void>((resolve) => {
			const req = factory.open('semantic-atlas/old/index', 1);
			req.onupgradeneeded = () => {
				req.result.createObjectStore('notes', { keyPath: 'id' });
				req.result.createObjectStore('meta');
			};
			req.onsuccess = () => {
				req.result.close();
				resolve();
			};
		});
		const store = await openIndexStore('old', factory);
		expect(await store.analysis()).toBeNull();
		const snapshot = { createdAt: 1, clusterOf: { 'a.md': 1 }, positions: { 'a.md': [0.5, -2] as [number, number] }, clusters: [{ id: 1, name: 'A', manual: false, members: ['a.md'] }] };
		await store.setAnalysis(snapshot);
		expect(await store.analysis()).toEqual(snapshot);
		await store.clear();
		expect(await store.analysis()).toBeNull();
		store.close();
	});
});
