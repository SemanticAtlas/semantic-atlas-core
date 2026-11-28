/**
 * Main-thread client of the embedding worker: requests with promises, notes streamed back one
 * by one. The host creates the worker (blob URL of the bundled worker, or a module URL).
 */
import type { NoteInput } from '../model/contract.js';
import type { WorkerRequest, WorkerResponse } from './protocol.js';
import type { EmbeddedNote, SessionConfig } from './session.js';

export interface WorkerLike {
	postMessage(message: WorkerRequest, transfer?: Transferable[]): void;
	addEventListener(type: 'message', listener: (event: MessageEvent<WorkerResponse>) => void): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	terminate(): void;
}

/** A request without its id (distributes over the union). */
type Body = Exclude<WorkerRequest, { type: 'thread' }> extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

interface Pending {
	onNote?: (note: EmbeddedNote) => void;
	onNoteError?: (noteId: string, message: string) => void;
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
}

export class EmbeddingClient {
	private next = 1;
	private readonly pending = new Map<number, Pending>();
	private failed: Error | null = null;

	constructor(private readonly worker: WorkerLike) {
		worker.addEventListener('message', (event) => {
			this.receive(event.data);
		});
		worker.addEventListener('error', (event) => {
			this.fail(new Error(event.message || 'Embedding worker crashed'));
		});
	}

	init(config: SessionConfig, transfer: Transferable[] = []): Promise<{ dims: number; maxTokens: number; threads: number }> {
		return this.send({ type: 'init', config }, {}, transfer) as Promise<{ dims: number; maxTokens: number; threads: number }>;
	}

	/** Embeds the notes in order; `onNote` receives each result as soon as it is ready. */
	embedNotes(notes: NoteInput[], onNote: (note: EmbeddedNote) => void, onNoteError?: (noteId: string, message: string) => void): Promise<void> {
		const handlers: Omit<Pending, 'resolve' | 'reject'> = { onNote };
		if (onNoteError) handlers.onNoteError = onNoteError;
		return this.send({ type: 'embedNotes', notes }, handlers) as Promise<void>;
	}

	embedQuery(text: string): Promise<Float32Array> {
		return this.send({ type: 'embedQuery', text }) as Promise<Float32Array>;
	}

	/** Stops the worker at once; pending requests are rejected. */
	terminate(): void {
		this.worker.terminate();
		this.fail(new Error('Embedding worker stopped'));
	}

	private send(body: Body, handlers: Omit<Pending, 'resolve' | 'reject'> = {}, transfer: Transferable[] = []): Promise<unknown> {
		if (this.failed) return Promise.reject(this.failed);
		const id = this.next++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { ...handlers, resolve, reject });
			this.worker.postMessage({ ...body, id }, transfer);
		});
	}

	private receive(msg: WorkerResponse): void {
		const p = this.pending.get(msg.id);
		if (!p) return;
		switch (msg.type) {
			case 'note':
				p.onNote?.(msg.note);
				return;
			case 'noteError':
				p.onNoteError?.(msg.noteId, msg.message);
				return;
			case 'ready':
				this.pending.delete(msg.id);
				p.resolve({ dims: msg.dims, maxTokens: msg.maxTokens, threads: msg.threads });
				return;
			case 'query':
				this.pending.delete(msg.id);
				p.resolve(msg.vector);
				return;
			case 'done':
				this.pending.delete(msg.id);
				p.resolve(undefined);
				return;
			case 'error':
				this.pending.delete(msg.id);
				p.reject(new Error(msg.message));
				return;
		}
	}

	private fail(error: Error): void {
		this.failed = error;
		for (const p of this.pending.values()) p.reject(error);
		this.pending.clear();
	}
}
