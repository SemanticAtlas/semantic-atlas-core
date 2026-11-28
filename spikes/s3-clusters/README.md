# Spike S3: modularity or CPM for the clusters (decision D9)

Date 2026-11-28. The vectors are granite-r2 vectors of the 480 S2 documents (Wikipedia introductions, French and English, 8 topics), computed with `embed.wasm`. Clustering uses Leiden from engine 0.3.0, with a 5-run consensus and seed 1. `sweep.mjs` produces `results.json`.

## Verdict

**Modularity, γ = 1 by default, on the kNN graph corrected by local scaling.** CPM is not better. By the specification's rule, it had to gain at least 0.02 AMI **and** recover small themes, and it does neither.

| Graph | Setting | Clusters | AMI vs topics, 480 docs | AMI, 3 topics reduced to 8 docs |
|---|---|--:|--:|--:|
| kNN (k = 15, union) | modularity γ = 1 | 9 | 0.601 | 0.637 |
| kNN | modularity γ = 1.5 | 12 | 0.607 | 0.676 |
| kNN | CPM γ = 1 × density | 8 | 0.588 | 0.632 |
| kNN | CPM γ = 2 × density | 20 | 0.578 | 0.674 |
| **kNN + local scaling** | **modularity γ = 1** | **9** | **0.627** | **0.696** |
| kNN + local scaling | modularity γ = 1.5 | 12 | 0.631 | 0.680 |
| kNN + local scaling | CPM γ = 1 × density | 11 | 0.608 | 0.696 |
| kNN + local scaling | CPM γ = 2 × density | 21 | 0.576 | 0.621 |

The full sweeps (γ from 0.25 to 3 for modularity, 0.5 to 16 × density for CPM) are in `results.json`. Both objectives peak at about the same AMI, at 8 to 12 clusters.

## Findings

- **Hub correction**: local scaling adds about 0.03 AMI, even though hubness is moderate here (k-occurrence skewness 0.90). It is cheap, so it is used by default. Its candidate kNN lists take 3 k neighbours.
- **Resolution**: γ = 1 to 1.5 is best for these 8 broad topics. A vault's real themes are narrower, so the resolution stays a user setting, with the hierarchy giving coarser and finer levels.
- **Small themes**: no setting recovered any of them (0/3). The test is not conclusive: eight random articles of a broad topic, such as "Technology", are not a coherent theme. A planted test of narrow, coherent small themes remains to be done on the reference vault (specification, section 8).
- **Target**: AMI 0.63 is below the specification's target of 0.65. That target is meant for the reference vault, whose themes are narrower than these broad Wikipedia topics. This is to be confirmed there.

## Reproduce

```sh
ENGINE_DIR=../../../semantic-atlas-engine node embed.mjs   # vectors.bin (not versioned)
ENGINE_DIR=../../../semantic-atlas-engine node sweep.mjs
```
