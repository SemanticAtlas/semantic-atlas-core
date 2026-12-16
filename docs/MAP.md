# Map of notes (`MapView`)

Notes placed by meaning, coloured by cluster, with each cluster's name at its centre. The positions come from `analyzeVault` (`note.x`, `note.y`): a force layout of the semantic graph, started from the previous positions so that the map changes little from one analysis to the next. t-SNE, UMAP and PaCMAP projections come later.

```ts
import { MapView, MAP_CSS } from '@semanticatlas/core';

const view = new MapView(container, { labels, onOpen: (id) => openNote(id) });
view.setData({
	groups: clusters.map((c) => ({ id: c.id, name: c.name, stability: c.stability })),
	points: notes.map((n) => ({ id: n.id, label: n.title, group: n.cluster, x: n.x, y: n.y, size: n.centrality })),
});
view.setFilter('war'); // notes whose title contains every word (accents and case ignored)
view.isolate(3); // one cluster alone; null shows every cluster
view.refreshTheme(); // after a theme change
view.dispose();
```

## Reading

- **Colours**: Paul Tol's palettes (18 colours readable with colour-blindness), chosen by the cluster's stable identifier, so a cluster keeps its colour from one analysis to the next. Each name is drawn on the map and in the legend, so colour is never the only cue. `PALETTES` names the palettes a host can offer: `muted` (this one, the default), `vibrant` (Paul Tol's, 7 colours) and `okabe-ito` (Okabe and Ito's, 8 colours, grey instead of black), all readable with colour-blindness; `colourOf(group, palette)` gives a group's colour in one of them.
- **Size** of a point: the `size` given, 0 to 1. Centrality, the cosine to the cluster centroid, is a good default.
- **Names**: drawn larger for larger clusters, kept inside the frame, and skipped when they would overlap a larger one.
- **Instability**: a cluster whose stability is below 0.6 is marked as unstable in the table.
- **What the positions mean**: closeness on the map reflects closeness in meaning **locally**. The distance between two far-apart groups and the area of a group carry little meaning. Say so next to the map.

## Interaction

| Action | Mouse | Keyboard (map focused) |
|---|---|---|
| Show a note's title | hover | `n` / `p`: next / previous note shown |
| Open a note | double-click | Enter; or a button in the table |
| Highlight a cluster | hover or focus its legend button | Tab through the legend |
| Show one cluster alone | click its legend button (again to show all) | Space / Enter on the legend button |
| Pan / zoom | drag / wheel | arrows / `+` `-`, `0` to fit |

The status line (`role="status"`) gives the number of notes shown. The table lists every cluster with its notes, and follows the filter and the isolation.
