# View state

`RelationsView`, `MapView`, `ExplorerView` and `SpaceView` (and the elements built on them) share one way to save and restore what the user sees, and to move to a note from code (a guided tour, a link from elsewhere).

| Method | What it does |
|---|---|
| `getViewState(): ViewState` | The state now, synchronously (also right after a click, before `sa-viewchange`). Elements return `null` before their first render. |
| `setViewState(state, { animate? })` | Restores a state. No animation by default. Throws `ViewStateError` for a state of another `kind` or `version`: catch it and call `fitAll`. |
| `centerOn(id, { animate?, zoom? })` | Selects a note that is shown and centres the view on it. Returns `false`, and changes nothing, when the note is not shown (filtered out, outside the focus of `<sa-relations>`, in another isolated cluster, unknown). `zoom` is relative to the view of every note shown (1); without it the zoom is kept. Animated by default. |
| `onViewChange(state)` / event `sa-viewchange` | Sent about 300 ms after the user stops moving the camera or selecting, and after `centerOn`; not after `setViewState`. |

With reduced motion (the view's `reducedMotion` option, by default the user's `prefers-reduced-motion`), nothing is animated.

```ts
interface ViewState {
	version: 1;
	kind: 'relations' | 'map' | 'explorer' | 'space';
	camera: { x: number; y: number; scale: number; width: number; height: number } // 2D
		| { target: [number, number, number]; distance: number; yaw: number; pitch: number }; // space
	selected: string | null;
	focus?: string | null; // relations
	depth?: number; // relations
	group?: number | null; // map: cluster shown alone
	path?: string[]; // explorer: drift path
}
```

- **Camera**: in the coordinates of the data. A 2D camera is the world point at the centre, pixels per unit, and the size of the view it was taken in; restored in a view of another size, the scale changes so that the same area stays visible (the smaller of the two ratios). Scales are kept between 1/64 and 64.
- **Restore order**: filters first (`<sa-relations>`: focus and depth, an unknown focus shows every note; `<sa-map>`: the isolated cluster), then the selection (an unknown or hidden note selects nothing), then the camera **as given**: restoring a selection never moves the camera.
- **What is not in the state**: data, the text filter and the encodings (the host sets them), and positions of a live layout.

## Colours of groups

`<sa-relations>` draws a note with a `group` in `colourOf(group)`, the colour `<sa-map>` uses for the same cluster (Paul Tol's muted then light palettes, 18 colours, colour-blind safe; they repeat beyond 18). A legend gets the exact colour from `colourOf(group)` or the element's `groupColour(group)`; the colour does not depend on the theme. The group name is in the table of links (column **Group**) and in the tooltip of a note.

## Touch

Every view zooms with two fingers (pinch) around the middle of the fingers, and pans as that middle moves; the 3D space brings its camera closer or further. A single finger keeps the view's own gestures (pan, select, drag a note); when a second finger touches, the gesture the first one started is cancelled. `installPinch` and `pinchCamera` (in `render/pinch`) give the same gesture to a host's own canvas.
