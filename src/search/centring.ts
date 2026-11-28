/**
 * Per-language centring of note vectors (decision D14, spike S5). Multilingual models put notes
 * of one language closer together whatever their topic; subtracting the mean vector of the
 * notes of each language (the mean of all notes when the language is not known) removes much of
 * that, so that clusters and neighbours follow topics across languages. On the S2 bench it
 * raised the topic purity of granite from 0.686 to 0.705, translation retrieval unchanged.
 * The language is guessed from French and English common words; no label is needed.
 */

export type Lang = 'fr' | 'en';

const FR = new Set('le la les des du de et est une un dans pour que qui sur au aux par avec ce cette sont il elle ses son leur en ou plus se ne pas a été'.split(' '));
const EN = new Set('the of and is a an in to that which on for with by as are was it its this from or be has have at were not'.split(' '));

/** 'fr', 'en', or null when the text has no common word of either or as many of both. */
export function detectLanguage(text: string): Lang | null {
	let f = 0;
	let e = 0;
	for (const w of text.toLowerCase().match(/[\p{L}']+/gu) ?? []) {
		if (FR.has(w)) f++;
		if (EN.has(w)) e++;
	}
	return f > e ? 'fr' : e > f ? 'en' : null;
}

/** Running means of note vectors, per language and overall; centres vectors on them. */
export class LanguageCentring {
	private readonly sums = new Map<Lang | 'all', Float64Array>();
	private readonly counts = new Map<Lang | 'all', number>();
	private readonly members = new Map<string, { vector: Float32Array; lang: Lang | null }>();
	/** Increases whenever the means change: centred vectors computed before are stale. */
	version = 0;

	constructor(readonly dims: number) {}

	get size(): number {
		return this.members.size;
	}

	private bump(key: Lang | 'all', v: Float32Array, sign: number): void {
		let s = this.sums.get(key);
		if (!s) {
			s = new Float64Array(this.dims);
			this.sums.set(key, s);
		}
		for (let i = 0; i < this.dims; i++) s[i]! += sign * v[i]!;
		this.counts.set(key, (this.counts.get(key) ?? 0) + sign);
	}

	/** Adds (or replaces) the raw vector of a note and its language. */
	add(id: string, vector: Float32Array, lang: Lang | null): void {
		this.remove(id);
		this.members.set(id, { vector, lang });
		this.bump('all', vector, 1);
		if (lang) this.bump(lang, vector, 1);
		this.version++;
	}

	remove(id: string): void {
		const m = this.members.get(id);
		if (!m) return;
		this.members.delete(id);
		this.bump('all', m.vector, -1);
		if (m.lang) this.bump(m.lang, m.vector, -1);
		this.version++;
	}

	/** Language recorded for a note. */
	langOf(id: string): Lang | null {
		return this.members.get(id)?.lang ?? null;
	}

	/** The vector minus the mean of its language (or of all notes), normalised to unit length. */
	centre(vector: Float32Array, lang: Lang | null): Float32Array {
		const key = lang && (this.counts.get(lang) ?? 0) > 0 ? lang : 'all';
		const count = this.counts.get(key) ?? 0;
		if (count === 0) return vector;
		const sum = this.sums.get(key)!;
		const out = new Float32Array(this.dims);
		let n = 0;
		for (let i = 0; i < this.dims; i++) {
			const x = vector[i]! - sum[i]! / count;
			out[i] = x;
			n += x * x;
		}
		n = Math.sqrt(n);
		if (n === 0) return vector;
		for (let i = 0; i < this.dims; i++) out[i]! /= n;
		return out;
	}
}
