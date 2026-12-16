# Explorer

`ExplorerView` draws every note placed by meaning, with the variables, links and paths the host chooses. It knows nothing of where the positions come from (a projection, the force simulation) nor of what the colours mean: the host computes them with the encodings below. Canvas 2D, no dependency.

```ts
const view = new ExplorerView(container, {
	labels: { canvas, legend, shown, selected },   // translated strings
	onSelect: (id) => showCard(id),                 // null when cleared
	onHover: (id) => showPreview(id),               // null when the pointer leaves
	onOpen: (id) => openNote(id),
	maxEdges: 3000,
});
view.setData({ nodes, edges, legend, areas });
view.setPositions(xs, ys);          // animated change of layout (not with reduced motion)
view.setEdgeKinds(['link', 'suggested']);
view.setFilter('jazz');             // title words, accents and case ignored
view.highlight(indices);            // dims the other notes
view.setPath(ids);                  // drift path
view.follow(id);                    // selects and centres
view.fitAll();
```

- **Nodes**: `{ id, label, x, y, colour, size }`, size from 0 to 1.
- **Edges**: `{ a, b, kind }`, kind `link`, `embed`, `property` or `suggested` (dashed, accent colour). Above `maxEdges`, only the edges of the hovered or selected note are drawn.
- **Legend**: categories (`categoricalColours(...).legend`: hovering an entry highlights its notes, pressing it shows them alone) or a scale (`numericColours`: minimum, colours, maximum and the colour of missing values).
- **Areas**: names drawn at the centre of their visible members (clusters); overlapping names are skipped.
- **Hover**: `onHover(id)` reports changes under a mouse or pen without selecting; `null` clears the preview on leaving, filtering out the node or replacing the data. Touch gestures do not produce hover previews.
- **Keyboard**: arrows move the view, + and − zoom, 0 shows everything, N and P select the next and previous note (announced in the status line), Enter opens it, Escape clears the selection.
- **Theme**: the `--sa-*` custom properties, as for the other views; `refreshTheme()` after a theme change. `EXPLORER_CSS` gives default styles; a host with its own stylesheet may copy and adapt them.

## Encodings

- `categoricalColours(values, { max, palette, colourOf, otherLabel, missingLabel })`: the most frequent values (17 with the default `muted` palette, one less than the size of the palette) get a colour of the palette (or the colour given by `colourOf`, for example a cluster's), the others "other", missing values grey.
- `numericColours(values)`: viridis by rank; missing values (NaN) grey and counted apart.
- `sizes(values)`: 0 to 1 by rank; `null` gives a fixed size.

## Drift

`driftStep(current, knn, visited)` gives the next step of a walk to the most similar note not visited yet (or, when every neighbour was visited, the best neighbour of a neighbour), with its similarity, or `null` when nothing new is reachable. The host runs the timer and calls `follow`.
