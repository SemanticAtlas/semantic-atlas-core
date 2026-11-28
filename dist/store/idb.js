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
const MODELS_DB = 'semantic-atlas/models';
const indexDbName = (vaultKey) => `semantic-atlas/${vaultKey}/index`;
const request = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => {
        resolve(req.result);
    };
    req.onerror = () => {
        reject(req.error ?? new Error('IndexedDB request failed'));
    };
});
const done = (tx) => new Promise((resolve, reject) => {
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
function open(factory, name, upgrade, version = 1) {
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
export async function openModelStore(factory = indexedDB) {
    const db = await open(factory, MODELS_DB, (d) => {
        d.createObjectStore('ranges');
        d.createObjectStore('files', { keyPath: 'sha256' });
    });
    const tx = (stores, mode = 'readonly') => db.transaction(stores, mode);
    return {
        async load(sha256, index) {
            const v = (await request(tx('ranges').objectStore('ranges').get([sha256, index])));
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
                if (!cursor)
                    return;
                const key = cursor.key;
                if (key[0] === sha256)
                    cursor.delete();
                cursor.continue();
            };
            await done(t);
        },
        async getFile(sha256) {
            const v = (await request(tx('files').objectStore('files').get(sha256)));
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
            const all = (await request(tx('files').objectStore('files').getAll()));
            return all.map(({ sha256, name, size }) => ({ sha256, name, size }));
        },
        close: () => {
            db.close();
        },
    };
}
export async function openIndexStore(vaultKey, factory = indexedDB) {
    // Version 2 adds the analysis store; stores missing from older versions are created.
    const db = await open(factory, indexDbName(vaultKey), (d) => {
        if (!d.objectStoreNames.contains('notes'))
            d.createObjectStore('notes', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta'))
            d.createObjectStore('meta');
        if (!d.objectStoreNames.contains('analysis'))
            d.createObjectStore('analysis');
    }, 2);
    const tx = (stores, mode = 'readonly') => db.transaction(stores, mode);
    return {
        async meta() {
            return (await request(tx('meta').objectStore('meta').get('info'))) ?? null;
        },
        async setMeta(meta) {
            const t = tx('meta', 'readwrite');
            t.objectStore('meta').put(meta, 'info');
            await done(t);
        },
        async getNote(id) {
            return (await request(tx('notes').objectStore('notes').get(id))) ?? null;
        },
        async putNotes(records) {
            const t = tx('notes', 'readwrite');
            const s = t.objectStore('notes');
            for (const r of records)
                s.put(r);
            await done(t);
        },
        async deleteNotes(ids) {
            const t = tx('notes', 'readwrite');
            const s = t.objectStore('notes');
            for (const id of ids)
                s.delete(id);
            await done(t);
        },
        async allNotes() {
            return (await request(tx('notes').objectStore('notes').getAll()));
        },
        async hashes() {
            const out = new Map();
            const t = tx('notes');
            await new Promise((resolve, reject) => {
                const req = t.objectStore('notes').openCursor();
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) {
                        resolve();
                        return;
                    }
                    const r = cursor.value;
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
            return (await request(tx('analysis').objectStore('analysis').get('last'))) ?? null;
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
export async function deleteAllData(vaultKey, factory = indexedDB, options) {
    const names = [indexDbName(vaultKey), ...(options.models ? [MODELS_DB] : [])];
    for (const name of names) {
        await new Promise((resolve, reject) => {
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
//# sourceMappingURL=idb.js.map