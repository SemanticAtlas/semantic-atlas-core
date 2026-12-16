/**
 * Visual encodings of the explorer: colour by a category (cluster, folder, tag, role) or by a
 * number (date, PageRank, relevance), size by a number. Numbers are mapped by rank, so that a few
 * extreme values do not flatten the rest. Missing values stay visible, in grey, never as zero.
 */
import { PALETTES, type PaletteName } from '../map/view.js';

/** Colour-blind-safe sequential scale (viridis, 9 steps, dark to light). */
export const SEQUENTIAL = ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'] as const;
export const MISSING_COLOUR = '#9a9a9a';
export const OTHER_COLOUR = '#c8c8c8';

export interface LegendEntry {
	label: string;
	colour: string;
	count: number;
	/** Indices of the items of this entry. */
	members: number[];
}

export interface CategoricalEncoding {
	colours: string[];
	legend: LegendEntry[];
}

export interface CategoricalOptions {
	/** Categories with their own colour (default: one less than the size of the palette). */
	max?: number;
	/** Palette of the categories (`muted` by default). */
	palette?: PaletteName;
	/** Fixed colour of a category (for example a cluster's). */
	colourOf?: (value: string) => string;
	otherLabel?: string;
	missingLabel?: string;
}

export function categoricalColours(values: readonly (string | null | undefined)[], options: CategoricalOptions = {}): CategoricalEncoding {
	const palette: readonly string[] = PALETTES[options.palette ?? 'muted'];
	const max = options.max ?? palette.length - 1;
	const members = new Map<string, number[]>();
	const missing: number[] = [];
	values.forEach((v, i) => {
		if (v === null || v === undefined || v === '') {
			missing.push(i);
			return;
		}
		const m = members.get(v) ?? [];
		m.push(i);
		members.set(v, m);
	});
	const order = [...members.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
	const colours = new Array<string>(values.length).fill(MISSING_COLOUR);
	const legend: LegendEntry[] = [];
	const other: number[] = [];
	order.forEach(([value, idx], rank) => {
		if (rank >= max) {
			other.push(...idx);
			return;
		}
		const colour = options.colourOf?.(value) ?? palette[rank % palette.length]!;
		for (const i of idx) colours[i] = colour;
		legend.push({ label: value, colour, count: idx.length, members: idx });
	});
	if (other.length > 0) {
		other.sort((a, b) => a - b);
		for (const i of other) colours[i] = OTHER_COLOUR;
		legend.push({ label: options.otherLabel ?? 'Other', colour: OTHER_COLOUR, count: other.length, members: other });
	}
	if (missing.length > 0) legend.push({ label: options.missingLabel ?? 'Missing', colour: MISSING_COLOUR, count: missing.length, members: missing });
	return { colours, legend };
}

/** Rank of each finite value in [0, 1] (ties share their mean rank); NaN for missing values. */
function ranks(values: readonly number[]): number[] {
	const idx = values.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v));
	idx.sort((a, b) => a[0] - b[0]);
	const out = new Array<number>(values.length).fill(Number.NaN);
	const last = idx.length - 1;
	for (let s = 0; s < idx.length; ) {
		let e = s;
		while (e < idx.length && idx[e]![0] === idx[s]![0]) e++;
		const r = last > 0 ? (s + e - 1) / 2 / last : 0.5;
		for (let t = s; t < e; t++) out[idx[t]![1]] = r;
		s = e;
	}
	// All values equal: the middle.
	if (idx.length > 1 && idx[0]![0] === idx[last]![0]) for (const [, i] of idx) out[i] = 0.5;
	return out;
}

export interface NumericEncoding {
	colours: string[];
	min: number;
	max: number;
	missing: number;
}

export function numericColours(values: readonly number[]): NumericEncoding {
	const r = ranks(values);
	const finite = values.filter((v) => Number.isFinite(v));
	return {
		colours: r.map((x) => (Number.isNaN(x) ? MISSING_COLOUR : SEQUENTIAL[Math.min(SEQUENTIAL.length - 1, Math.floor(x * SEQUENTIAL.length))]!)),
		min: finite.length > 0 ? Math.min(...finite) : Number.NaN,
		max: finite.length > 0 ? Math.max(...finite) : Number.NaN,
		missing: values.length - finite.length,
	};
}

/** Relative sizes in [0, 1] by rank; `null` values (fixed size) and missing values get 0.5. */
export function sizes(values: readonly number[] | null, n = values?.length ?? 0): number[] {
	if (!values) return new Array<number>(n).fill(0.5);
	return ranks(values).map((x) => (Number.isNaN(x) ? 0.5 : x));
}
