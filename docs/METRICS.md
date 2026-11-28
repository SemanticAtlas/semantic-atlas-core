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
