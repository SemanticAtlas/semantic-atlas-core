import { describe, expect, it } from 'vitest';
import { keywordLabels, type ClusterDocs } from '../src/analysis/naming';
import { carryNames, jaccard, matchClusters } from '../src/analysis/matching';

const doc = (title: string, headings: string[] = [], tags: string[] = []) => ({ title, headings, tags });

describe('keywordLabels (c-TF-IDF)', () => {
	const clusters: ClusterDocs[] = [
		{ id: 1, docs: [doc('Photosynthèse des plantes'), doc('Les plantes et la lumière', ['Chlorophylle']), doc('Croissance des plantes', [], ['botanique'])] },
		{ id: 2, docs: [doc('Le jazz bebop'), doc('Histoire du jazz', ['Bebop']), doc('Jazz modal')] },
		{ id: 3, docs: [doc('Notes de réunion'), doc('Réunion de lundi'), doc('Réunion projet plantes')] },
	];
	const labels = keywordLabels(clusters, { terms: 3 });

	it('picks the words that tell a cluster apart from the others', () => {
		expect(labels.get(1)!.terms[0]).toBe('plantes');
		expect(labels.get(2)!.terms[0]).toBe('jazz');
		expect(labels.get(3)!.terms[0]).toBe('réunion');
	});

	it('shows words in their original spelling, accents kept, and drops stop words', () => {
		const all = [...labels.values()].flatMap((l) => l.terms);
		expect(all).toContain('réunion');
		for (const stop of ['les', 'des', 'de', 'la', 'et', 'du', 'le']) expect(all).not.toContain(stop);
	});

	it('also scores two-word phrases from titles', () => {
		const label = keywordLabels([{ id: 1, docs: [doc('Machine learning basics'), doc('Machine learning models'), doc('Deep machine learning')] }, { id: 2, docs: [doc('Cooking pasta'), doc('Cooking rice')] }], { terms: 3 });
		expect(label.get(1)!.terms).toContain('machine learning');
	});

	it('builds a readable name from the first terms', () => {
		expect(labels.get(2)!.name.toLowerCase()).toContain('jazz');
		expect(labels.get(2)!.name.length).toBeGreaterThan(0);
	});

	it('ignores a term found in many notes of nearly every cluster (a title suffix, a template word)', () => {
		// Titles end with the language: every note of the first clusters, half of the others.
		const themed = (theme: string, words: string[], allFr: boolean): ClusterDocs['docs'] =>
			words.map((w, i) => doc(`${w} (${allFr || i % 2 ? 'fr' : 'en'})`, [theme], i % 2 ? [] : ['source']));
		const label = keywordLabels(
			[
				{ id: 1, docs: themed('Jazz', ['bebop', 'swing', 'modal', 'blues'], true) },
				{ id: 2, docs: themed('Plantes', ['racines', 'feuilles', 'fleurs', 'graines'], true) },
				{ id: 3, docs: themed('Étoiles', ['naines', 'géantes', 'pulsars', 'novas'], false) },
				{ id: 4, docs: themed('Cuisine', ['pâtes', 'riz', 'sauces', 'pain'], false) },
			],
			{ terms: 3 },
		);
		for (const l of label.values()) {
			expect(l.terms).not.toContain('fr');
			expect(l.terms).not.toContain('source');
		}
		expect(label.get(1)!.terms).toContain('jazz');
	});

	it('gives an empty label to an empty cluster without failing', () => {
		expect(keywordLabels([{ id: 9, docs: [] }], { terms: 3 }).get(9)).toEqual({ terms: [], name: '' });
	});
});

describe('matchClusters', () => {
	it('keeps the identifier of the previous cluster with the largest overlap', () => {
		const prev = new Map([
			[10, new Set(['a', 'b', 'c'])],
			[20, new Set(['d', 'e', 'f'])],
		]);
		const next = [['d', 'e', 'x'], ['a', 'b', 'c', 'y'], ['z']];
		expect(matchClusters(prev, next)).toEqual([20, 10, 21]);
	});

	it('gives each previous identifier to at most one new cluster', () => {
		const prev = new Map([[1, new Set(['a', 'b', 'c', 'd'])]]);
		expect(matchClusters(prev, [['a', 'b'], ['c', 'd']])).toEqual([1, 2]);
	});

	it('numbers clusters from 1 the first time', () => {
		expect(matchClusters(new Map(), [['a'], ['b']])).toEqual([1, 2]);
	});
});

describe('carryNames', () => {
	it('keeps a name when the cluster shares at least 60 % of its members (Jaccard)', () => {
		const named = [{ members: new Set(['a', 'b', 'c', 'd', 'e']), name: 'Jazz', manual: false }];
		expect(carryNames(named, [['a', 'b', 'c', 'd', 'x']])).toEqual([{ name: 'Jazz', manual: false }]);
		expect(carryNames(named, [['a', 'b', 'x', 'y', 'z']])).toEqual([null]);
	});

	it('prefers a manual name, then the best overlap', () => {
		const named = [
			{ members: new Set(['a', 'b', 'c']), name: 'Auto', manual: false },
			{ members: new Set(['a', 'b', 'c', 'd']), name: 'Mine', manual: true },
		];
		expect(carryNames(named, [['a', 'b', 'c', 'd']])).toEqual([{ name: 'Mine', manual: true }]);
	});

	it('jaccard of two sets', () => {
		expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
		expect(jaccard(new Set(), new Set())).toBe(0);
	});
});
