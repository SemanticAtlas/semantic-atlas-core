# Analysis of a vault

`analyzeVault(engine, input, options, previous)` turns note vectors and explicit links into clusters, names, roles and measures. Every step is computed by the engine (`@semanticatlas/engine` 0.3.0, WebAssembly) and is deterministic for a given seed. It is CPU-heavy: run it in the analysis worker (`@semanticatlas/core/analysis-worker`, driven by `AnalysisClient`). Each measure is defined in [METRICS.md](METRICS.md) here and in the engine's.

## Steps

1. **Semantic graph**:
   - exact k nearest neighbours of the note vectors, with k = round(√n) clamped to [5, 15];
   - hubness (skewness of the k-occurrence);
   - correction by **local scaling** on 3k candidates (default, spike S3: +0.03 AMI);
   - union symmetrisation.
2. **Similarities**: centiles of 20,000 random pairs, and **near duplicates** (kNN pairs above the 99.9th centile and a cosine of 0.95). Translations of the same text count as near duplicates, since the default model is close to blind to language.
3. **Isolation** of each note: 1 − similarity to its nearest neighbour, also as a centile of the vault.
4. **Clusters**:
   - Leiden with modularity, γ = 1 by default (decision D9, spike S3);
   - consensus of 10 runs, with stability per cluster and per note;
   - clusters smaller than max(3, n / 200) merged into their most connected neighbour, unless they form an isolated component;
   - a cluster whose stability is below 0.6 is unstable: show it as such.
5. **Stable identifiers and names**:
   - identifiers carried over from the previous run by maximal overlap;
   - names by c-TF-IDF on titles, headings, tags and text, ignoring words found in at least a quarter of the notes and three clusters out of four (title suffixes, template words);
   - a previous name kept when the cluster keeps at least 60 % of its members (Jaccard);
   - manual names first.
6. **Quality**: modularity, cosine silhouette (overall and per cluster; sampled above 2,000 notes) and conductance per cluster.
7. **Roles on the semantic graph**: participation coefficient and within-module z-score (Guimerà and Amaral). Simplified role: core, connector or peripheral; members are ordered by **centrality**, the cosine to the cluster centroid.
8. **Explicit links**: PageRank (directed), betweenness (undirected, 512 sampled sources above that size), k-core numbers and articulation points.

Below 10 notes nothing is computed, and `skipped` says why.

## Measured on the S2 documents

480 Wikipedia introductions (French and English, 8 topics), granite-r2 vectors, Node 24, one core:

- **Time**: the whole analysis takes 0.4 s.
- **Clusters**: 10, with AMI 0.632 against the topics.
- **Names**: readable, for example "Mathématiques, variable", "Empire, war", "Jeu, rugby", "Water, ice", "Circuit, electrical".
- **Stability**: one cluster of 4 notes is unstable (0.45).
- **Silhouette**: 0.078. It is typical of high-dimensional cosine geometry, and must be shown as it is, not as a grade.

## Neighbours and suggested links

The result also carries:

- `knn`: the nearest neighbours of each note (n × k indices and similarities, most similar first), for walks such as the explorer's drift;
- `suggestions`: links worth a look, from `suggestLinks` (see [LINKS.md](LINKS.md)). The score is first evaluated on the vault's own links (`evaluation`); the combination with shared neighbours and tags is used only if it wins (`weights`), otherwise the cosine alone. Near duplicates and the pairs in `options.suggestions.exclude` (judged by the user) are left out. Pass `input.tags` to let shared tags count.

## Names from a language model (optional)

`namingPrompt(clusters, { axes, taken, language })` builds one request for all the clusters: the titles of the 25 most central notes of each (never their content), the interest axes and the names already taken. `parseNaming(answer, ids)` reads the JSON answer and keeps only valid entries (known id, given once, a name of 2 to 5 words, a one-sentence summary); anything else is rejected and the keyword names stay. The core sends nothing: the host sends the request with the user's consent, to the endpoint the user configured, and shows the proposals before applying any.

## Without vectors: analysis by the links

`analyzeLinks(engine, { ids, docs, links }, options, previous)` (`AnalysisClient.analyzeLinks` in the worker) gives the same result shape as `analyzeVault` with `mode: 'links'`, for a host without the embedding model: clusters are the communities of the explicit link graph (Leiden, consensus of ten runs, small communities merged), notes without any link form one cluster of their own (`unlinkedCluster`), names come from titles, headings and tags (c-TF-IDF), and roles, centralities and the map come from the link graph. Identifiers, names and positions carry over from `previous` as with vectors. Measures that need vectors are absent: silhouette and isolation are NaN, near duplicates and suggested links are empty.
