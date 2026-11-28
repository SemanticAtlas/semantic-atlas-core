# Structure: does the organisation follow the meaning?

`compareStructure(engine, input, options)` compares how the notes are organised by hand (links, folders, tags) with how they group by meaning. It runs in the analysis worker: `AnalysisClient.structure(input, options)`.

```ts
const { report } = await client.structure({
	ids,
	semantic,               // cluster of each note (from analyzeVault)
	links,                  // [a, b] index pairs of explicit links
	folders,                // folder of each note ('' for the root)
	tags,                   // main tag of each note, or null
	knn: { k, neighbours }, // from analyzeVault's result
}, { seed: 1, nullSamples: 20 });
```

## What it reports

- **Agreement of the partitions, two by two**: semantic clusters, communities of the link graph (Leiden, notes with at least one link), folders, and main tags (notes with a tag). For each pair, on the notes present in both: adjusted mutual information (AMI) and adjusted Rand index (ARI). 1 means the same grouping, 0 what chance would give. Pairs sharing fewer than 10 notes are left out.
- **Modularity of the links under the semantic clusters**, compared with 20 random graphs with the same degrees (double edge swaps): a z-score well above 2 means the links follow the meaning more than chance would. Needs at least 20 links.
- **Concrete lists**:
  - semantic clusters of at least 5 notes with no link inside (themes never linked together);
  - folders of at least 5 notes spread over clusters (the main cluster holds less than 70 % of them and another at least 20 %);
  - notes whose folder holds under 20 % of their semantic neighbours while another folder holds at least 60 % (a note perhaps filed in the wrong place).

Definitions and limits: [METRICS.md](METRICS.md).
