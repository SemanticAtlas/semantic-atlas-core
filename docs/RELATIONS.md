# Relations view (`<sa-relations>`)

The graph of explicit links between notes: who links to whom. Notes are laid out by the engine's force simulation and drawn on a canvas. A table of links gives the same information to keyboard and screen-reader users.

## Use it as a custom element

```ts
import { createAtlas, defineRelationsElement, type RelationsElement } from '@semanticatlas/core';

const atlas = await createAtlas(engineWasmBytes); // bytes of @semanticatlas/engine/engine.wasm
defineRelationsElement(customElements); // once per window; does nothing if already defined

const el = document.createElement('sa-relations') as RelationsElement;
el.atlas = atlas;
el.labels = { list: 'Liens entre les notes', note: 'Note', outgoing: 'Liens vers', incoming: 'Liée depuis' };
el.data = {
	nodes: [{ id: 'a.md', label: 'Alpha' }, { id: 'b.md', label: 'Beta' }],
	edges: [{ from: 'a.md', to: 'b.md', kind: 'link', count: 1 }],
};
el.addEventListener('sa-open', (e) => openNote((e as CustomEvent<{ id: string }>).detail.id));
container.append(el);

el.focusNote = 'a.md'; // local graph around a note
el.depth = 2; // links followed in either direction; null focus shows everything
```

| Property | Meaning |
|---|---|
| `atlas` | Result of `createAtlas`. Required before the element renders. |
| `data` | `{ nodes: { id, label }[], edges: EdgeInput[] }`. Edges to unknown ids are counted as unresolved. |
| `labels` | Interface strings in the host's language (see `RelationsLabels`; English by default). |
| `focusNote`, `depth` | Local graph: the notes within `depth` links of `focusNote`. |
| `reducedMotion` | Forces the reduced-motion mode; defaults to the user's `prefers-reduced-motion`. |
| `showUnresolved` | Draws the targets of unresolved links as ghost notes (off by default). Set it before the element is first rendered. |
| `refreshTheme()` | Re-reads the colours after a theme change. |

Event `sa-open` (`detail: { id }`, bubbles, composed) is sent on double-click, on Enter, or from the table. For a ghost note, `detail` is `{ id, unresolved: true }`, where `id` is the raw link target, so the host can offer to create the note.

## Use it without custom elements

`new RelationsView(container, atlas, { labels, onOpen, showUnresolved, reducedMotion, layers, params, seed })`; `onOpen(id, info?)` receives `{ unresolved: true }` for a ghost note, then `setData`, `setFocus(id, depth)`, `refreshTheme()` and `dispose()`. This suits hosts with several windows (each window has its own element registry) or their own component system. Add `RELATIONS_CSS` (or equivalent styles) to the page.

`view.setDisplay({ showAllLabels, showArrows, linkWidth, labelFade })` changes display without restarting the layout. With `showAllLabels: false`, focused, selected and hovered nodes keep their labels; with `true`, other labels are drawn when they fit without overlaps. `linkWidth` is clamped from 0.25 to 4. Optional `labelFade` is a zoom threshold from 0 to 4: below it, other labels progressively fade; zero disables fading. Views that do not call this method keep their existing drawing behavior.

`view.setLayout('static')` uses a deterministic radial placement, grouping identifiers by their first path segment and centering the local focus. The same identifiers and focus give the same positions regardless of input order; adding or removing identifiers can change the layout. It does not start a simulation. `view.setLayout('force')` returns to the force layout. In static mode, dragging the background pans; nodes are not draggable.

`view.setGivenPositions(positions)` (a `Map` from note id to `[x, y]`, in any unit) and `view.setLayout('given')` place the notes where the host says, for example by meaning: the positions are scaled around the origin (`givenTargets`), and every note is pulled to its target while the other forces fade to 5 %, so that notes do not overlap. Notes without a position stand in a column to the right. Without any position the given layout is the force layout. Between `force` and `given`, and when the positions change, the notes move from where they are, keeping the selection; the camera follows unless the user moved it. On `<sa-relations>`: the properties `layout` and `givenPositions`. `view.layoutMode()` gives the layout in use.

## Interaction

| Action | Mouse or touch | Keyboard (canvas focused) |
|---|---|---|
| Select a note, highlight its neighbours | click | `n` / `p`: next / previous note (announced) |
| Open a note | double-click | Enter; or the buttons of the table |
| Move a note | drag it (released afterwards; kept in place with Shift) | — |
| Pan | drag the background | arrow keys |
| Zoom | wheel | `+` / `-`; `0` fits everything |
| Clear the selection | — | Escape |

## Display

- **Edge kinds are told apart by the line, not only by colour**: links are solid, embeds dashed, property links dotted, and links to notes that do not exist yet dash-dotted. An arrowhead points to the target.
- **Ghost notes** (with `showUnresolved`): one hollow, faded node per missing target, shared by all the notes that link to it, and labelled with the raw target. In the table, a ghost is listed in italics with `labels.unresolvedNote` ("(not created)" by default). In a local graph, only the ghosts of the visible notes are shown.
- **Selection and focus** get a ring. Other notes are dimmed while a note is selected.
- **Node size** grows with the number of links.
- **Labels** are always shown for the selected, hovered and focused notes and for the neighbours of the selection. Everyone else is labelled when zoomed in, the most linked first, skipping labels that would overlap.
- **Status line** (`role="status"`): number of notes, links and unresolved links.
- **Colours** come from CSS custom properties, so the host's light or dark theme decides: `--sa-node`, `--sa-accent`, `--sa-edge`, `--sa-text`, `--sa-background`, `--sa-font`, and `--sa-semantic` for the semantic overlays. Group colours come from a palette: `setPalette(name)` (the `palette` property of `<sa-relations>`, see `PALETTES`) changes it without moving the notes, and `groupColour(group)` follows it, for a legend.

## Motion and resources

- **Animation**: the simulation runs one tick per animation frame and stops once stable. Nothing runs at rest or while the page is hidden.
- **Reduced motion**: with `prefers-reduced-motion` (or `reducedMotion: true`), the layout is computed off screen and only the stable result is drawn.
- **Cleanup**: `dispose()` (or removing the element) releases the simulation, the listeners and the DOM.

## Limits of this first version

- Canvas 2D only (WebGL, for several thousand notes, comes later), and the simulation runs on the main thread. That is fine for a few hundred notes: 2,000 nodes take about 3 ms per tick in the engine, plus the drawing.
- No long-press pinning on touch screens yet.

A demo is in `docs/demo/` (`node scripts/build-demo.mjs`, then serve `demo-dist/`).

## Groups and view state

`data.nodes[i].group` (and `data.groups`, `{ id, name }[]`) colours the notes like `<sa-map>` and adds a **Group** column to the table. `getViewState`, `setViewState`, `centerOn` and `sa-viewchange` are described in [VIEW-STATE.md](VIEW-STATE.md); `centerOn` keeps the focus and depth and returns `false` for a note outside them.

## Custom node styles

Each node may also have `colour` (a CSS colour; `null` uses the theme) and `size` (a relative value from 0 to 1, clamped and mapped like the explorer). An explicit colour takes precedence over the group colour; without one, the group and then theme are used. An absent or non-finite size uses the existing degree-based radius. Ghosts keep their default appearance. Arrowheads and labels account for the drawn size.

Provide `colourLabel` and `sizeLabel` with human-readable values, including an explicit label for missing data, so they are available in the table; their headers use `labels.colour` and `labels.size`. The host can use `categoricalColours`, `numericColours` and `sizes` to build the same encodings as the explorer.

`setNodeStyles([{ id, colour, size, colourLabel, sizeLabel }])` replaces the styles for all notes without restarting the simulation or changing the camera or selection. Omitted notes return to their group colour and degree-based size; unknown IDs are ignored. It is also available on `<sa-relations>`, including before mounting. `setData` replaces the data and its styles as usual.

## Semantic and suggested overlays

The host may supply `data.overlays` as `{ from, to, kind: 'semantic' | 'suggested' }[]`. Each pair is undirected and drawn with a distinct line pattern without an arrow. Semantic pairs take the colour `--sa-semantic` (`Theme.semantic`, teal by default), next to the selection too, so they are never taken for links; suggested pairs take the link colour. Visible pairs also appear in separate, labelled table columns, with buttons to open the other note. Reversed duplicates, self-pairs, unknown notes and pairs outside the current local graph are omitted. The host chooses which overlays to provide. `setOverlays(overlays)` changes them without restarting the layout or changing the camera and selection. They do not change the explicit links, status counts or local neighbourhood. By default they do not change the force layout either. `setSemanticForce(strength)` (the `semanticForce` property of `<sa-relations>`, 0 to 1) makes the semantic pairs pull their notes together with that weight, where a written link weighs 1, and packs the notes they join as one component. Suggested pairs never move notes. Changing the strength, or the overlays while it is above 0, goes on from where the notes are, keeping the camera and the selection. At 0 only the written links lay the notes out again. `Atlas.createSimulation` accepts the engine's `SimulationOptions` (`weighted`) for this. Suggestion actions remain the host's responsibility.

## Node size

`setNodeScale(scale)` on the view, or the element's `nodeScale` property, multiplies every node radius (0.25 to 4, 1 by default) without moving the notes; the area that picks a note grows with it. Node sizes otherwise come from the link degree, or from `nodes[i].size` (0 to 1) given by the host. `graphNodeRadius({ degree, size, scale })` gives the radius drawn, for a legend.

## Disconnected groups

A force layout pushes disconnected groups and isolated notes away from the rest, which leaves empty space once the view fits everything. The view packs the connected components (each keeps its shape; rows, largest first, 40 units apart, the row width chosen for the view's aspect ratio) and uses the packed arrangement only when it shows the notes at least 8 % larger (with hysteresis); the move is smoothed. Measured: eight small groups and twenty isolated notes are shown 10 % larger; four rings of fifteen notes are left as they are. `pack: false` turns it off. Dragging a note works the same.
