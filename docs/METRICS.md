# Metrics

Every measure computed by the core has an entry here: definition, layer used, complexity, validity limit and reference. A measure without an entry must not be displayed by an application.

## Cosine similarity (vector search)

- **Definition**: dot product of two L2-normalised embeddings, from −1 to 1.
- **Layer**: semantic (embeddings of notes or passages).
- **Complexity**: d multiply-adds per pair (d = 384); exact search costs n × d per query.
- **Validity**: a raw cosine is not comparable from one model to another, or even across regions of one model's space. Show ranks, or centiles of the vault's distribution (planned), not absolute values.
- **Reference**: Reimers and Gurevych (2019), Sentence-BERT.

## Reciprocal Rank Fusion

- **Definition**: score(item) = Σ over the lists of 1 / (k + rank), with k = 60.
- **Layer**: search (BM25 list and vector list).
- **Complexity**: linear in the length of the lists.
- **Validity**: scores only rank items; they are not probabilities and not comparable across queries.
- **Reference**: Cormack, Clarke and Büttcher (2009).

## c-TF-IDF (cluster names without a language model)

- **Definition**: for a term t and a cluster c, `tf(t, c) × log(1 + A / f(t))`, where `tf(t, c)` is the weighted count of t in c divided by the cluster's total weight, `f(t)` is the weighted count of t over all clusters, and `A` is the average total weight per cluster. Weights: title 3, tag 2, heading 1, body text 0.25. Two-word phrases (from titles, headings and text) count only if they appear at least twice, and get a 1.2 bonus. A word mostly found inside a chosen phrase is skipped, and so is a word sharing a long root with a chosen one (two languages or two forms).
- **Input**: titles, headings, tags and cleaned text of each cluster's notes.
- **Complexity**: linear in the number of words.
- **Validity**: a label, not a measure. On broad, heterogeneous clusters it picks frequent but narrow words. It does not translate: a mixed-language cluster may show words from both languages. Show it as a suggested name that the user can change.
- **Reference**: Grootendorst (2022), BERTopic: neural topic modeling with a class-based TF-IDF procedure.

## Cluster matching and name carry-over

- **Definition**: each new cluster takes the identifier of the previous cluster with which it shares the most members (greedy, largest overlap first, each identifier used once); otherwise it gets a new identifier. A name carries over when the Jaccard index of the member sets is at least 0.6. Manual names come first, then the best Jaccard, each name used once.
- **Input**: the member sets of two partitions.
- **Complexity**: O(new clusters × previous clusters × members) at worst.
- **Validity**: when a cluster splits or merges, only one side keeps the identifier and name, by design.
- **Reference**: Jaccard (1912).

## Interest axes: score, relevance, nearest axis, centiles

- **Definition**: the score of a note on an axis is the cosine between the note vector and the axis vector. An axis vector is the embedded description, or the normalised mean of example notes. Relevance is the best score; the nearest axis is the one that gives it. Each score is also given as a centile among the vault's notes on that axis, and the relevance as a centile among relevances.
- **Input**: note vectors (semantic layer).
- **Complexity**: notes × axes × dimensions.
- **Validity**: compare centiles, not raw cosines. An axis described by one short phrase is a coarse probe. The "nearest axis" of a note far from every axis is meaningless: show its relevance centile beside it.
- **Reference**: cosine similarity of sentence embeddings (Reimers and Gurevych, 2019).

## Recent activity

- **Definition**: share of a note's semantic neighbours modified (or dated) within the last N days, among its dated neighbours.
- **Input**: kNN neighbours (semantic layer), modification dates.
- **Complexity**: O(k) per note.
- **Validity**: undefined below a minimum number of dated neighbours (never 0). A modification date may reflect a bulk edit or a sync rather than real work.
- **Reference**: —

## Precursor

- **Definition**: observed share of a note's dated neighbours dated after it, minus the share expected by chance (the share of the vault's other dated notes dated after it). A positive excess means the note came before its neighbourhood.
- **Input**: kNN neighbours, note dates (property, creation or modification, as configured).
- **Complexity**: O(k) per note plus a scan of the sorted vault dates.
- **Validity**: undefined for an undated note or below a minimum number of dated neighbours. Creation dates change when files are copied: prefer a date property.
- **Reference**: —

## Cluster growth

- **Definition**: number of notes per cluster and per period (year, quarter or month), over every period from the first to the last dated note. Undated notes are counted apart.
- **Input**: cluster assignment, note dates.
- **Complexity**: linear.
- **Validity**: depends on the date chosen. Notes imported in bulk show up as a spike.
- **Reference**: —

## Suggested link score

- **Definition**: for an unlinked pair (a, b), `cosine(a, b) + w_AA × AA / (1 + AA) + w_tags × J`, where AA is the Adamic-Adar index on the explicit links (Σ over the notes linked to both of 1 / log(degree)) and J the Jaccard index of their tag sets. Candidates are the kNN pairs that are not linked, judged by the user or near duplicates. A pair with a common neighbour is flagged as "two links apart". The weights are zero (cosine alone) unless the evaluation below keeps the combination.
- **Layer**: semantic (cosine), explicit links (Adamic-Adar), tags.
- **Complexity**: O(n k) candidates, each O(min degree) for the common neighbours.
- **Validity**: a ranking, not a probability. A high score means "worth a look"; on Wikipedia, 20 to 30 % of the 50 best candidates are real links.
- **Reference**: Adamic and Adar (2003); Liben-Nowell and Kleinberg (2007), The link-prediction problem for social networks.

## Link evaluation: AUC and precision at k

- **Definition**: 20 % of the links are masked at random (seeded); the score is computed on the remaining graph. Half of the masked links tune the weights (grid 0 to 0.4); on the other half, **AUC** is the probability that a masked link scores higher than a random unlinked pair (10 per link, ties count half; Mann-Whitney U), and **precision at k** the share of masked links among the k best candidates (k = 50). The combination is kept when its AUC beats the cosine alone by at least 0.02 and its precision is not lower.
- **Layer**: explicit links (truth), plus the score's layers.
- **Complexity**: O(links × degree + n k) per weight setting; 25 settings.
- **Validity**: needs at least 15 masked links in the test half (about 150 links); below that, "insufficient data" and the cosine alone. Random negatives make the AUC optimistic (most random pairs are far apart): precision at k is the harder measure. Links missing from the vault count as false positives, so precision is a lower bound.
- **Reference**: Hanley and McNeil (1982), on the AUC; Lü and Zhou (2011), Link prediction in complex networks: a survey.

## Explorer encodings: colour and size by rank

- **Definition**: a numeric variable is mapped to a 9-step viridis scale, and a size to 0 to 1, by its rank among the notes (ties share their mean rank), not by its value. Missing values are grey (colour) or the middle size, never zero. A category keeps its own colour for the 17 most frequent values; the rest are "other".
- **Complexity**: O(n log n).
- **Validity**: ranks show order, not distance: two notes of very different values may get close colours. The legend gives the minimum and maximum values.
- **Reference**: Nuñez, Anderton and Renslow (2018), cividis/viridis for colour-vision deficiency.

## Projection quality: trustworthiness, continuity, k-NN preservation

- **Definition**: for k = 10, **trustworthiness** penalises notes that are neighbours on the map but not in the embedding space (by how far down their true rank is), **continuity** the reverse (true neighbours pushed away on the map); both from 0 to 1, 1 being best. **k-NN preservation** is the mean share of a note's 10 nearest neighbours (cosine) that are also among its 10 nearest on the map. Computed by the engine on up to 2,000 sampled notes.
- **Layer**: semantic (vectors) against the 2D map.
- **Complexity**: O(s n d) for s sampled notes.
- **Validity**: local measures only: they say nothing of the distances between far groups. Thresholds of the specification: trustworthiness ≥ 0.90 for t-SNE and ≥ 0.85 for UMAP and PaCMAP, continuity ≥ 0.85, preservation ≥ 0.35.
- **Reference**: Venna and Kaski (2001), Neighborhood preservation in nonlinear projection methods; Kaski et al. (2003).

## Structure: agreement of partitions (AMI, ARI)

- **Definition**: for two partitions of the same notes (semantic clusters, link communities, folders, main tags), the adjusted mutual information (Vinh, Epps and Bailey 2010, arithmetic normalisation) and the adjusted Rand index (Hubert and Arabie 1985), computed by the engine on the notes present in both. 1: same grouping; 0: chance; slightly negative values are possible.
- **Layer**: semantic, explicit links (Leiden communities of the undirected link graph, notes with at least one link), folders, tags (the note's tag used by the most notes).
- **Complexity**: O(n + groups²).
- **Validity**: at least 10 notes in common. AMI corrects for the number of groups; ARI is more sensitive to group sizes. Folders and tags are hand-made and often coarser or finer than the clusters: a low value says the two groupings differ, not that one is wrong.
- **Reference**: Vinh, Epps and Bailey (2010); Hubert and Arabie (1985).

## Structure: link modularity against a degree-preserving null model

- **Definition**: modularity of the undirected link graph under the semantic clusters, and its z-score against 20 random graphs with the same degrees (10 double edge swaps per edge, refusing loops and duplicates, seeded): z = (observed − mean) / standard deviation.
- **Layer**: explicit links, semantic clusters.
- **Complexity**: O(20 × (links + n)).
- **Validity**: at least 20 links. A high z-score says that links follow meaning more than chance with the same degrees; it does not say which links are missing (see suggested links).
- **Reference**: Newman (2006); Maslov and Sneppen (2002), on degree-preserving rewiring.

## Structure: scattered folders and misplaced notes

- **Definition**: a folder of at least 5 notes is scattered when its main cluster holds less than 70 % of its notes and another cluster at least 20 %. A note is misplaced when its folder holds under 20 % of its k nearest semantic neighbours while another folder holds at least 60 % (at least 3 neighbours).
- **Layer**: folders against the semantic clusters and the kNN graph.
- **Complexity**: O(n k).
- **Validity**: thresholds are rules of thumb. A folder may on purpose gather different themes (a project, a period): these lists invite a look, they do not ask for a change.

## Centile of a related note

- **Definition**: share (0 to 100) of 4,000 random pairs of notes of the index (deterministic draw) whose cosine is below the pair's cosine.
- **Layer**: semantic (note vectors).
- **Complexity**: O(pairs × d) once per 10 % change of the index size, then O(log pairs) per hit.
- **Validity**: relative to this index: the same pair has another centile in another vault. Below about the 90th centile a pair is hardly related. Undefined (NaN) with fewer than two notes.

## Per-language centring

- **Definition**: the language of a note is 'fr' or 'en' when it has more French than English common words or the reverse (31 and 30 words), else undecided. Each vector (note, passage, query, axis) minus the running mean of the note vectors of its language (of all notes when undecided), normalised to unit length.
- **Layer**: semantic (note and passage vectors).
- **Complexity**: O(d) per vector; the centred indexes are rebuilt (O(vectors × d)) when the means changed since the last query.
- **Validity**: measured on 480 Wikipedia introductions in French and English (spike S5): purity +0.019 for granite, translation retrieval unchanged, detector right on every document. Other languages are left undecided (centred on the overall mean). Short queries are usually undecided.
- **Reference**: spike S5 report (`spikes/s5-qwen3/README.md`, branch `spike/s5-qwen3`); Mu and Viswanath (2018), All-but-the-top, for mean removal of embeddings.
