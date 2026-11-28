/** Messages between the main thread and the embedding worker. */
import type { NoteInput } from '../model/contract.js';
import type { EmbeddedNote, SessionConfig } from './session.js';
export type WorkerRequest = {
    id: number;
    type: 'init';
    config: SessionConfig;
} | {
    id: number;
    type: 'embedNotes';
    notes: NoteInput[];
} | {
    id: number;
    type: 'embedQuery';
    text: string;
} | {
    id: number;
    type: 'dispose';
};
export type WorkerResponse = {
    id: number;
    type: 'ready';
    dims: number;
    maxTokens: number;
} | {
    id: number;
    type: 'note';
    note: EmbeddedNote;
} | {
    id: number;
    type: 'noteError';
    noteId: string;
    message: string;
} | {
    id: number;
    type: 'done';
} | {
    id: number;
    type: 'query';
    vector: Float32Array;
} | {
    id: number;
    type: 'error';
    message: string;
};
//# sourceMappingURL=protocol.d.ts.map