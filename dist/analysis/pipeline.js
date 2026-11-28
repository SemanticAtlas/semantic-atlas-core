import { centileRank } from './axes.js';
import { carryNames, matchClusters } from './matching.js';
import { keywordLabels } from './naming.js';
import { NO_COMBINATION, evaluateLinkScores, pairKey, suggestLinks } from '../links/suggest.js';
const ROLES = ['core', 'connector', 'peripheral'];
const empty = (reason) => ({
    k: 0,
    hubSkewness: 0,
    hubCorrection: 'none',
    clusters: [],
    notes: new Map(),
    nearDuplicates: [],
    quality: { modularity: 0, silhouette: 0, clusterCount: 0, sizes: [], mergedClusters: 0 },
    similarityCentiles: new Float64Array(0),
    knn: { k: 0, neighbours: new Uint32Array(0), similarities: new Float32Array(0) },
    suggestions: { items: [], evaluation: { status: 'insufficient', links: 0, positives: 0 }, weights: { ...NO_COMBINATION } },
    skipped: reason,
});
export function analyzeVault(engine, input, options = {}, previous) {
    const { ids, vectors, dims } = input;
    const n = ids.length;
    const minNotes = options.minNotes ?? 10;
    if (n < minNotes)
        return empty(`${n} notes: at least ${minNotes} are needed`);
    const seed = options.seed ?? 1;
    const resolution = options.resolution ?? 1;
    const objective = options.objective ?? 'modularity';
    const correction = options.hubCorrection ?? 'localScaling';
    // Semantic graph.
    const k = Math.min(options.k ?? engine.defaultK(n), n - 1);
    const plain = engine.knnGraph(vectors, n, dims, k);
    const hub = engine.hubness(plain, k);
    const graph = correction === 'none' ? plain.symmetric : engine.correctHubs(engine.knnGraph(vectors, n, dims, Math.min(n - 1, 3 * k)), k, correction).symmetric;
    // Similarity distribution, near duplicates, isolation.
    const distribution = engine.similarityCentiles(vectors, n, dims, { seed });
    const duplicates = engine.nearDuplicates(plain, distribution, { centile: options.nearDuplicateCentile ?? 99.9, floor: options.nearDuplicateFloor ?? 0.95 });
    const isolation = engine.isolation(plain);
    const sortedIsolation = Float64Array.from(isolation).sort();
    // Clusters: consensus of several Leiden runs, then small clusters merged.
    const consensus = engine.consensus(graph, { objective, resolution, runs: options.consensusRuns ?? 10, seed });
    const minSize = options.minClusterSize ?? Math.max(3, Math.round(n / 200));
    const merged = engine.mergeSmallClusters(graph, consensus.membership, minSize);
    const labels = merged.labels;
    const groups = new Map();
    labels.forEach((c, i) => {
        const g = groups.get(c) ?? [];
        g.push(i);
        groups.set(c, g);
    });
    const order = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length || a - b);
    // Stable identifiers and names.
    const previousMembers = new Map();
    for (const [id, c] of previous?.clusterOf ?? []) {
        const set = previousMembers.get(c) ?? new Set();
        set.add(id);
        previousMembers.set(c, set);
    }
    const memberIds = order.map((c) => groups.get(c).map((i) => ids[i]));
    const stableIds = matchClusters(previousMembers, memberIds);
    const carried = carryNames(previous?.named ?? [], memberIds);
    const keywords = keywordLabels(order.map((c, j) => ({ id: j, docs: groups.get(c).map((i) => input.docs[i]) })), { terms: options.nameTerms ?? 5 });
    // Quality and roles on the semantic graph.
    const conductance = engine.conductance(graph, labels);
    const silhouette = engine.silhouette(vectors, n, dims, labels, n > 2000 ? { sample: 2000, seed } : {});
    const modularity = engine.modularity(graph, labels, resolution);
    const roles = engine.roles(graph, labels);
    // Centrality: cosine to the cluster's centroid.
    const centrality = new Float64Array(n);
    for (const c of order) {
        const members = groups.get(c);
        const centroid = new Float64Array(dims);
        for (const i of members)
            for (let d = 0; d < dims; d++)
                centroid[d] += vectors[i * dims + d];
        const norm = Math.hypot(...centroid) || 1;
        for (const i of members) {
            let s = 0;
            for (let d = 0; d < dims; d++)
                s += (vectors[i * dims + d] * centroid[d]) / norm;
            centrality[i] = s;
        }
    }
    // Centralities on the explicit link graph.
    const index = new Map(ids.map((id, i) => [id, i]));
    const rows = [];
    const cols = [];
    const vals = [];
    for (const e of input.links) {
        if (e.kind === 'unresolved')
            continue;
        const a = index.get(e.from);
        const b = index.get(e.to);
        if (a === undefined || b === undefined || a === b)
            continue;
        rows.push(a);
        cols.push(b);
        vals.push(e.count);
    }
    const links = engine.csrFromTriplets(n, Uint32Array.from(rows), Uint32Array.from(cols), Float32Array.from(vals));
    const undirectedLinks = engine.symmetrize(links);
    const pagerank = engine.pagerank(links).scores;
    const sources = options.betweennessSources ?? 512;
    const betweenness = engine.betweenness(undirectedLinks, n > sources ? { sources, seed } : {});
    const cores = engine.coreNumbers(undirectedLinks);
    const articulation = new Set(engine.articulationPoints(undirectedLinks));
    const clusters = order.map((c, j) => {
        const members = groups.get(c);
        const kw = keywords.get(j) ?? { terms: [], name: '' };
        const name = carried[j];
        const stability = members.reduce((s, i) => s + consensus.nodeStability[i], 0) / members.length;
        return {
            id: stableIds[j],
            name: name?.name ?? kw.name,
            manual: name?.manual ?? false,
            terms: kw.terms,
            size: members.length,
            stability,
            conductance: conductance[c] ?? 0,
            silhouette: silhouette.clusters[c] ?? 0,
            members: [...members].sort((a, b) => centrality[b] - centrality[a] || a - b).map((i) => ids[i]),
        };
    });
    const stableOf = new Map(order.map((c, j) => [c, stableIds[j]]));
    // Map: force layout of the semantic graph, started from the previous positions when known.
    const xs = new Float32Array(n).fill(Number.NaN);
    const ys = new Float32Array(n).fill(Number.NaN);
    if (options.layout ?? true) {
        const sim = engine.createSimulation(graph, {}, seed);
        ids.forEach((id, i) => {
            const p = previous?.positions?.get(id);
            if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
                sim.pin(i, p[0], p[1]);
                sim.unpin(i);
            }
        });
        // A warm start needs less heat to settle.
        if (previous?.positions && previous.positions.size > 0)
            sim.reheat(0.3);
        sim.step(1000);
        sim.positionsInto(xs, ys);
        sim.dispose();
    }
    // Suggested links: evaluated on the vault's own links, near duplicates and judged pairs left out.
    const linkInput = {
        ids,
        vectors,
        dims,
        knn: { k: plain.k, neighbours: plain.neighbours, similarities: plain.similarities },
        links: input.links,
        tags: input.tags ?? ids.map(() => []),
    };
    const evaluation = evaluateLinkScores(linkInput, { seed });
    const weights = evaluation.status === 'ok' ? evaluation.weights : { ...NO_COMBINATION };
    const items = suggestLinks(linkInput, {
        weights,
        limit: options.suggestions?.limit ?? 200,
        exclude: new Set((options.suggestions?.exclude ?? []).map(([a, b]) => pairKey(a, b))),
        duplicates: new Set(duplicates.pairs.map((p) => pairKey(ids[p.a], ids[p.b]))),
    });
    const notes = new Map();
    ids.forEach((id, i) => {
        notes.set(id, {
            cluster: stableOf.get(labels[i]),
            stability: consensus.nodeStability[i],
            role: ROLES[roles.simpleRoles[i]] ?? 'peripheral',
            participation: roles.participation[i],
            withinModuleZ: roles.withinModuleZ[i],
            centrality: centrality[i],
            isolation: isolation[i],
            isolationCentile: centileRank(sortedIsolation, isolation[i]),
            pagerank: pagerank[i],
            betweenness: betweenness[i],
            coreNumber: cores[i],
            articulation: articulation.has(i),
            x: xs[i],
            y: ys[i],
        });
    });
    return {
        mode: 'meaning',
        k,
        hubSkewness: hub.skewness,
        hubCorrection: correction,
        clusters,
        notes,
        nearDuplicates: duplicates.pairs.map((p) => ({ a: ids[p.a], b: ids[p.b], similarity: p.similarity })),
        quality: { modularity, silhouette: silhouette.mean, clusterCount: clusters.length, sizes: clusters.map((c) => c.size), mergedClusters: consensus.clusterCount - merged.count },
        similarityCentiles: distribution.centiles,
        knn: { k: plain.k, neighbours: plain.neighbours, similarities: plain.similarities },
        suggestions: { items, evaluation, weights },
    };
}
//# sourceMappingURL=pipeline.js.map