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
