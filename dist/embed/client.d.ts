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
export declare class EmbeddingClient {
    private readonly worker;
    private next;
    private readonly pending;
    private failed;
    constructor(worker: WorkerLike);
    init(config: SessionConfig, transfer?: Transferable[]): Promise<{
        dims: number;
        maxTokens: number;
        threads: number;
    }>;
    /** Embeds the notes in order; `onNote` receives each result as soon as it is ready. */
    embedNotes(notes: NoteInput[], onNote: (note: EmbeddedNote) => void, onNoteError?: (noteId: string, message: string) => void): Promise<void>;
    embedQuery(text: string): Promise<Float32Array>;
    /** Stops the worker at once; pending requests are rejected. */
    terminate(): void;
    private send;
    private receive;
    private fail;
}
//# sourceMappingURL=client.d.ts.map