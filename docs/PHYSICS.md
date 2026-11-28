# Free physics

A real-time force simulation of the notes, as in a usual graph view, with the colours and names of the clusters, a pull towards each cluster (cohesion) and a spring towards the map of meaning (anchoring). The simulation is the engine's (0.5.0); it runs in the **physics worker** (`@semanticatlas/core/physics-worker`), driven by `PhysicsClient`, and `ExplorerView` draws it.

```ts
const client = new PhysicsClient(new Worker(physicsWorkerUrl));
await client.init(engineWasm);
client.onFrame(({ x, y, stable }) => view.setLivePositions(x, y));
client.start({
	n,
	edges: physicsEdges(n, links, knn, { links: 1, semantic: 0.5, minSimilarity: similarityAtCentile(knn, 50) }),
	groups,                 // cluster of each note (Uint32Array), for cohesion
	anchors: { x, y },      // a projection, for anchoring
	positions: { x, y },    // start from the projection
	params: { charge: -30, linkDistance: 30, velocityDecay: 0.4 },
	forces: { cohesion: 0.3, anchor: 0.2, collide: 4 },
	frames: !prefersReducedMotion,
});
client.setForces({ anchor: 1 }); client.setParams({ charge: -60 });
client.pin(i, x, y); client.unpin(i); client.reheat(); client.freeze();
```

## 3D

`client.start({ ..., dims: 3, anchors: { x, y, z }, positions: { x, y, z } })` runs the engine's 3D simulation (octree, θ = 0.6 by default); frames carry `z`, and `pin(i, x, y, z)` and `setAnchors(x, y, z)` take the third coordinate. Draw it with `SpaceView.setLivePositions(x, y, z)`. A 3D step costs 3 to 4 times a 2D one (engine 0.6.0).

## Forces

- **Springs** on the simulated edges, `link_distance` long. Explicit links and semantic edges (each note to its nearest neighbours above a similarity) are simulated separately: each kind has its stiffness, 0 leaving it out (`physicsEdges`); a semantic edge's stiffness is multiplied by its similarity.
- **Repulsion** by Barnes-Hut, **centre** pull and **velocity decay**, as in d3-force.
- **Cohesion**, 0 to 1: pull towards the current centre of the note's cluster.
- **Anchoring**, 0 to 1: spring towards the note's place on the chosen projection, the other forces fading as it grows. At 0, pure physics; at 1, the map of meaning, still slightly animated.
- **Collision**: notes kept `2 × radius` apart.

The temperature falls at each tick; below a threshold the simulation is stable and **the worker stops**: nothing runs at rest. Any change (forces, parameters, drag, anchors) warms it up again. With `frames: false` (reduced motion), the worker computes the stable state and sends only that.

## Measured (engine tests, specification section 8.4)

- Kinetic energy decreasing on at least 95 % of the ticks once alpha < 0.3, stable within 300 ticks, with every force on.
- Cohesion 0 → 1: mean intra-cluster distance over inter-cluster distance down by more than 30 %.
- Anchoring 1: mean distance to the projection under 2 % of its diameter.
- Same positions bit for bit for the same inputs and seed.

## View

`ExplorerView` options for the physics: `onNodeDrag(index, x, y, phase, pin)` (dragging a note; Shift or a long press pins it), `neighbourHighlight` (a selected note highlights its direct neighbours), `onAreaOpen(index)` (double-click on a cluster name), and the methods `setLivePositions(x, y)` (drawn at the next animation frame, cluster names following with smoothing) and `setHalo(on)` (translucent halo of each cluster's colour under its notes; `areas[i].colour`). Hovering a cluster name highlights the cluster; a click centres the view on it.
