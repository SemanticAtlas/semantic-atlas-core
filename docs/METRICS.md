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
