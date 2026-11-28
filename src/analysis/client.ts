/** Main-thread client of the analysis worker (one request at a time is enough). */
import type { AnalysisRequest, AnalysisResponse } from './protocol.js';
import type { AnalysisInput, AnalysisOptions, AnalysisResult, PreviousAnalysis } from './pipeline.js';
import type { ProjectionInput, ProjectionOptions, ProjectionResult } from './projection.js';
import type { StructureInput, StructureOptions, StructureReport } from './structure.js';
import type { LinkAnalysisInput, LinkAnalysisOptions } from './links.js';

export interface AnalysisWorkerLike {
	postMessage(message: AnalysisRequest, transfer?: Transferable[]): void;
	addEventListener(type: 'message', listener: (event: MessageEvent<AnalysisResponse>) => void): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	terminate(): void;
}

export class AnalysisClient {
	private next = 1;
	private readonly pending = new Map<number, { resolve: (r: AnalysisResponse) => void; reject: (e: Error) => void }>();
	private failed: Error | null = null;

	constructor(private readonly worker: AnalysisWorkerLike) {
		worker.addEventListener('message', (event) => {
			const p = this.pending.get(event.data.id);
			if (!p) return;
			this.pending.delete(event.data.id);
			if (event.data.type === 'error') p.reject(new Error(event.data.message));
			else p.resolve(event.data);
		});
		worker.addEventListener('error', (event) => {
			this.fail(new Error(event.message || 'Analysis worker crashed'));
		});
	}

	async init(engineWasm: BufferSource): Promise<void> {
		await this.send({ type: 'init', engineWasm });
	}

	async analyze(input: AnalysisInput, options: AnalysisOptions, previous?: PreviousAnalysis): Promise<{ result: AnalysisResult; ms: number }> {
		const body: Omit<Extract<AnalysisRequest, { type: 'analyze' }>, 'id'> = { type: 'analyze', input, options };
		if (previous) body.previous = previous;
		const r = await this.send(body);
		if (r.type !== 'result') throw new Error('Unexpected answer of the analysis worker');
		return { result: r.result, ms: r.ms };
	}

	/** A map of the notes by t-SNE, UMAP or PaCMAP (see `projectVault`). */
	async project(input: ProjectionInput, options: ProjectionOptions): Promise<{ projection: ProjectionResult; ms: number }> {
		const r = await this.send({ type: 'project', input, options });
		if (r.type !== 'projection') throw new Error('Unexpected answer of the analysis worker');
		return { projection: r.projection, ms: r.ms };
	}

	/** Analysis without vectors: clusters from the links (see `analyzeLinks`). */
	async analyzeLinks(input: LinkAnalysisInput, options: LinkAnalysisOptions = {}, previous?: PreviousAnalysis): Promise<{ result: AnalysisResult; ms: number }> {
		const body: Omit<Extract<AnalysisRequest, { type: 'analyzeLinks' }>, 'id'> = { type: 'analyzeLinks', input, options };
		if (previous) body.previous = previous;
		const r = await this.send(body);
		if (r.type !== 'result') throw new Error('Unexpected answer of the analysis worker');
		return { result: r.result, ms: r.ms };
	}

	/** Compares the semantic clusters with links, folders and tags (see `compareStructure`). */
	async structure(input: StructureInput, options: StructureOptions = {}): Promise<{ report: StructureReport; ms: number }> {
		const r = await this.send({ type: 'structure', input, options });
		if (r.type !== 'structure') throw new Error('Unexpected answer of the analysis worker');
		return { report: r.report, ms: r.ms };
	}

	terminate(): void {
		this.worker.terminate();
		this.fail(new Error('Analysis worker stopped'));
	}

	private send(body: AnalysisRequest extends infer R ? (R extends AnalysisRequest ? Omit<R, 'id'> : never) : never): Promise<AnalysisResponse> {
		if (this.failed) return Promise.reject(this.failed);
		const id = this.next++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.worker.postMessage({ ...body, id });
		});
	}

	private fail(error: Error): void {
		this.failed = error;
		for (const p of this.pending.values()) p.reject(error);
		this.pending.clear();
	}
}
