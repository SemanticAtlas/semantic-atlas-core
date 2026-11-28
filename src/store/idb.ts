/**
 * IndexedDB storage, local to the device. Everything here is a cache that can be rebuilt:
 * mobile systems may evict it, and it is never synced.
 *
 * - `semantic-atlas/models` (shared by every vault): download ranges and complete model files,
 *   keyed by SHA-256.
 * - `semantic-atlas/<vault key>/index`: one record per note (content hash, note vector, chunk
 *   vectors), plus the format, model and settings that built them. A different format, model
 *   or settings means the index is rebuilt, never read partially.
 */

export const INDEX_FORMAT_VERSION = 1;

export interface ChunkRecord {
	start: number;
	end: number;
	headings: string[];
	tokens: number;
	vector: Float32Array;
}

export interface NoteRecord {
	id: string;
	/** Hash of what was embedded (content and settings): unchanged means no work. */
	hash: string;
	title: string;
	vector: Float32Array;
	chunks: ChunkRecord[];
	/** Language guessed from the note's common words (for per-language centring); absent in older records. */
	lang?: 'fr' | 'en' | null;
}

/** What is kept of the last analysis: enough to keep identifiers, names and the map stable. */
export interface AnalysisSnapshot {
	createdAt: number;
	clusterOf: Record<string, number>;
	positions: Record<string, [number, number]>;
	clusters: { id: number; name: string; manual: boolean; members: string[] }[];
}

export interface IndexMeta {
	formatVersion: number;
	modelId: string;
	modelSha256: string;
	settingsHash: string;
}

const MODELS_DB = 'semantic-atlas/models';
const indexDbName = (vaultKey: string): string => `semantic-atlas/${vaultKey}/index`;

const request = <T>(req: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => {
			resolve(req.result);
		};
		req.onerror = () => {
			reject(req.error ?? new Error('IndexedDB request failed'));
		};
	});

const done = (tx: IDBTransaction): Promise<void> =>
	new Promise((resolve, reject) => {
		tx.oncomplete = () => {
			resolve();
		};
		tx.onerror = () => {
			reject(tx.error ?? new Error('IndexedDB transaction failed'));
		};
		tx.onabort = () => {
			reject(tx.error ?? new Error('IndexedDB transaction aborted'));
		};
	});

function open(factory: IDBFactory, name: string, upgrade: (db: IDBDatabase) => void, version = 1): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = factory.open(name, version);
		req.onupgradeneeded = () => {
			upgrade(req.result);
		};
		req.onsuccess = () => {
			resolve(req.result);
		};
		req.onerror = () => {
			reject(req.error ?? new Error(`Cannot open ${name}`));
		};
		req.onblocked = () => {
			reject(new Error(`${name} is blocked by another connection`));
		};
	});
}

export interface ModelStore {
	load(sha256: string, index: number): Promise<Uint8Array | null>;
	save(sha256: string, index: number, chunk: Uint8Array): Promise<void>;
	clear(sha256: string): Promise<void>;
	getFile(sha256: string): Promise<Uint8Array | null>;
	putFile(sha256: string, name: string, bytes: Uint8Array): Promise<void>;
	deleteFile(sha256: string): Promise<void>;
	listFiles(): Promise<{ sha256: string; name: string; size: number }[]>;
	close(): void;
}

export async function openModelStore(factory: IDBFactory = indexedDB): Promise<ModelStore> {
	const db = await open(factory, MODELS_DB, (d) => {
		d.createObjectStore('ranges');
		d.createObjectStore('files', { keyPath: 'sha256' });
	});
	const tx = (stores: string | string[], mode: IDBTransactionMode = 'readonly'): IDBTransaction => db.transaction(stores, mode);
	return {
		async load(sha256, index) {
			const v = (await request(tx('ranges').objectStore('ranges').get([sha256, index]))) as ArrayBuffer | undefined;
			return v ? new Uint8Array(v) : null;
		},
		async save(sha256, index, chunk) {
			const t = tx('ranges', 'readwrite');
			t.objectStore('ranges').put(chunk.slice().buffer, [sha256, index]);
			await done(t);
		},
		async clear(sha256) {
			// Walk the keys rather than use IDBKeyRange, which is not a global everywhere (tests, some workers).
			const t = tx('ranges', 'readwrite');
			const req = t.objectStore('ranges').openCursor();
			req.onsuccess = () => {
				const cursor = req.result;
				if (!cursor) return;
				const key = cursor.key as [string, number];
				if (key[0] === sha256) cursor.delete();
				cursor.continue();
			};
			await done(t);
		},
		async getFile(sha256) {
			const v = (await request(tx('files').objectStore('files').get(sha256))) as { bytes: ArrayBuffer } | undefined;
			return v ? new Uint8Array(v.bytes) : null;
		},
		async putFile(sha256, name, bytes) {
			const t = tx('files', 'readwrite');
			t.objectStore('files').put({ sha256, name, size: bytes.length, bytes: bytes.slice().buffer });
			await done(t);
		},
		async deleteFile(sha256) {
			const t = tx('files', 'readwrite');
			t.objectStore('files').delete(sha256);
			await done(t);
		},
		async listFiles() {
			const all = (await request(tx('files').objectStore('files').getAll())) as { sha256: string; name: string; size: number }[];
			return all.map(({ sha256, name, size }) => ({ sha256, name, size }));
		},
		close: () => {
			db.close();
		},
	};
}

export interface IndexStore {
	meta(): Promise<IndexMeta | null>;
	setMeta(meta: IndexMeta): Promise<void>;
	getNote(id: string): Promise<NoteRecord | null>;
	putNotes(records: readonly NoteRecord[]): Promise<void>;
	deleteNotes(ids: readonly string[]): Promise<void>;
	allNotes(): Promise<NoteRecord[]>;
	/** Content hash of every indexed note. */
	hashes(): Promise<Map<string, string>>;
	analysis(): Promise<AnalysisSnapshot | null>;
	setAnalysis(snapshot: AnalysisSnapshot): Promise<void>;
	/** Empties the index (notes and meta). */
	clear(): Promise<void>;
	close(): void;
}

export async function openIndexStore(vaultKey: string, factory: IDBFactory = indexedDB): Promise<IndexStore> {
	// Version 2 adds the analysis store; stores missing from older versions are created.
	const db = await open(
		factory,
		indexDbName(vaultKey),
		(d) => {
			if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'id' });
			if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
			if (!d.objectStoreNames.contains('analysis')) d.createObjectStore('analysis');
		},
		2,
	);
	const tx = (stores: string | string[], mode: IDBTransactionMode = 'readonly'): IDBTransaction => db.transaction(stores, mode);
	return {
		async meta() {
			return ((await request(tx('meta').objectStore('meta').get('info'))) as IndexMeta | undefined) ?? null;
		},
		async setMeta(meta) {
			const t = tx('meta', 'readwrite');
			t.objectStore('meta').put(meta, 'info');
			await done(t);
		},
		async getNote(id) {
			return ((await request(tx('notes').objectStore('notes').get(id))) as NoteRecord | undefined) ?? null;
		},
		async putNotes(records) {
			const t = tx('notes', 'readwrite');
			const s = t.objectStore('notes');
			for (const r of records) s.put(r);
			await done(t);
		},
		async deleteNotes(ids) {
			const t = tx('notes', 'readwrite');
			const s = t.objectStore('notes');
			for (const id of ids) s.delete(id);
			await done(t);
		},
		async allNotes() {
			return (await request(tx('notes').objectStore('notes').getAll())) as NoteRecord[];
		},
		async hashes() {
			const out = new Map<string, string>();
			const t = tx('notes');
			await new Promise<void>((resolve, reject) => {
				const req = t.objectStore('notes').openCursor();
				req.onsuccess = () => {
					const cursor = req.result;
					if (!cursor) {
						resolve();
						return;
					}
					const r = cursor.value as NoteRecord;
					out.set(r.id, r.hash);
					cursor.continue();
				};
				req.onerror = () => {
					reject(req.error ?? new Error('cursor failed'));
				};
			});
			return out;
		},
		async analysis() {
			return ((await request(tx('analysis').objectStore('analysis').get('last'))) as AnalysisSnapshot | undefined) ?? null;
		},
		async setAnalysis(snapshot) {
			const t = tx('analysis', 'readwrite');
			t.objectStore('analysis').put(snapshot, 'last');
			await done(t);
		},
		async clear() {
			const t = tx(['notes', 'meta', 'analysis'], 'readwrite');
			t.objectStore('notes').clear();
			t.objectStore('meta').clear();
			t.objectStore('analysis').clear();
			await done(t);
		},
		close: () => {
			db.close();
		},
	};
}

/** Deletes the index of a vault, and the downloaded models if `models` is true. */
export async function deleteAllData(vaultKey: string, factory: IDBFactory = indexedDB, options: { models: boolean }): Promise<void> {
	const names = [indexDbName(vaultKey), ...(options.models ? [MODELS_DB] : [])];
	for (const name of names) {
		await new Promise<void>((resolve, reject) => {
			const req = factory.deleteDatabase(name);
			req.onsuccess = () => {
				resolve();
			};
			req.onerror = () => {
				reject(req.error ?? new Error(`Cannot delete ${name}`));
			};
			req.onblocked = () => {
				reject(new Error(`${name} is still open elsewhere`));
			};
		});
	}
}
