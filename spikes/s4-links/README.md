# Spike S4: suggested links, evaluated on real links

Date 2026-11-28. Do the suggested-link scores find links that exist? The 480 S2 documents (Wikipedia introductions, French and English) come with the **real Wikipedia links between them** (`links.json`, fetched by `fetch_links.py` from the full articles, links through redirects included): 782 links between English articles, 427 between French ones, 918 distinct pairs once directions are merged. No link crosses languages.

`evaluateLinkScores` masks 20 % of the links at random, tunes the weights of the combined score on half of the masked links, and measures on the other half: AUC of the masked links against 10 random unlinked pairs each, and precision among the 50 best candidates (kNN pairs that are not linked). The combination is kept only when it beats the cosine alone by at least 0.02 of AUC without losing precision (spec, section 8.3). Tags are left empty: the topics are the ground truth of the clusters, so using them would be cheating. Five seeds; `eval.mjs` writes `results.json`.

## Results

| Pairs considered | AUC, cosine | AUC, combined | Precision at 50, cosine | Precision at 50, combined | Combination kept |
|---|--:|--:|--:|--:|--:|
| All | 0.865 | 0.894 | 0.00 | 0.17 | 5 / 5 |
| Same language only | 0.865 | 0.886 | 0.20 | 0.27 | 2 / 5 |

The tuned combination is always the cosine plus Adamic-Adar (weight 0.1 to 0.2); shared tags get no weight (none here).

## Findings

- **The cosine alone already reaches the target** (AUC ≥ 0.85 on average, 0.82 on the hardest seed). The combination adds 0.02 to 0.03, right at the threshold: depending on which links are masked, it is kept or not. This is the expected behaviour: the decision is made for each vault, on its own links.
- **Translations crowd the top**: with all pairs, the 50 most similar unlinked pairs are articles and their translation (cosine 0.95 to 0.97), never linked to each other in Wikipedia. Hence the zero precision of the cosine. In a bilingual vault, these pairs are worth showing, but as "probable translations" (near duplicates), not as missing links; the pipeline's near-duplicate threshold (centile 99.9, floor 0.95) catches part of them only.
- **Precision is low in absolute terms** (0.2 to 0.3 at 50): many close pairs are simply not linked in Wikipedia. A suggestion is an invitation to look, not a prediction to trust.
- The set has one id twice (`fr:Tripitaka`, two French titles for one article); `eval.mjs` keeps the first.

## Reproduce

```sh
python3 fetch_links.py            # development only: Wikipedia API, cached under ~/.cache
node ../s3-clusters/embed.mjs     # vectors.bin, needs a built engine checkout
npm run build && node eval.mjs    # from the repository root: npm run build, then node spikes/s4-links/eval.mjs
```

Wikipedia data is under CC BY-SA 4.0.
