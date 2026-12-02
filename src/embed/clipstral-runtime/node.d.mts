export interface ClipstralWorkerInfo {
	type: 'ready';
	revision: string;
	dims: number;
	device: string;
}

/** An isolated local Python worker using the pinned Clipstral checkpoint. */
export class ClipstralProcess {
	constructor(python: string, workerPath: string, args: string[]);
	ready(): Promise<ClipstralWorkerInfo>;
	embedText(text: string, maxTokens: number): Promise<number[]>;
	embedImage(image: Uint8Array): Promise<number[]>;
	close(): void;
	terminate(): void;
}
