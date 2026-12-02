import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const REVISION = 'bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff';

/** Node/Electron host transport. It never opens a listening socket. */
export class ClipstralProcess {
	#child;
	#pending = new Map();
	#next = 1;
	#failure = null;
	#ready;

	constructor(python, workerPath, args) {
		this.#child = spawn(python, [workerPath, ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
		this.#ready = new Promise((resolve, reject) => {
			this.#pending.set(0, { resolve, reject });
		});
		this.#child.on('error', (error) => this.#fail(error));
		this.#child.stdin.on('error', (error) => this.#fail(error));
		this.#child.on('close', (code, signal) => this.#fail(new Error(`Clipstral worker exited (${signal ?? code})`)));
		createInterface({ input: this.#child.stdout }).on('line', (line) => {
			try {
				const message = JSON.parse(line);
				if (message.type === 'ready') {
					if (message.revision !== REVISION || message.dims !== 1024 || !this.#pending.has(0)) throw new Error('Invalid Clipstral worker identity');
					this.#pending.get(0).resolve(message);
					this.#pending.delete(0);
					return;
				}
				const pending = this.#pending.get(message.id);
				if (!pending || message.id === 0) throw new Error('Unexpected Clipstral response');
				this.#pending.delete(message.id);
				if (typeof message.error === 'string') pending.reject(new Error(message.error));
				else if (Array.isArray(message.vector)) pending.resolve(message.vector);
				else pending.reject(new Error('Invalid Clipstral response'));
			} catch (error) {
				this.#fail(error instanceof Error ? error : new Error(String(error)));
				this.#child.kill();
			}
		});
	}

	async ready() {
		return this.#ready;
	}

	async #request(body) {
		await this.#ready;
		if (this.#failure) throw this.#failure;
		const id = this.#next++;
		return new Promise((resolve, reject) => {
			this.#pending.set(id, { resolve, reject });
			this.#child.stdin.write(`${JSON.stringify({ ...body, id })}\n`);
		});
	}

	embedText(text, maxTokens) {
		return this.#request({ type: 'text', text, maxTokens });
	}

	embedImage(image) {
		return this.#request({ type: 'image', data: Buffer.from(image).toString('base64') });
	}

	close() {
		this.#child.stdin.end();
	}

	terminate() {
		this.#child.kill();
	}

	#fail(error) {
		if (this.#failure) return;
		this.#failure = error;
		for (const pending of this.#pending.values()) pending.reject(error);
		this.#pending.clear();
	}
}
