# Space (3D)

`SpaceView` draws the notes in three dimensions with WebGL 2: points coloured by the host, segments for the links, cluster names facing the camera and fading with distance, labels of the hovered and selected notes. The positions come from a 3D projection (`projectVault(..., { dims: 3 })`) or the 3D physics.

```ts
const view = new SpaceView(container, { labels, onSelect, onHover, onOpen });
if (!view.supported()) showMessage();         // no WebGL 2: a message is shown in the view
view.setData({ nodes, edges, areas });         // nodes: { id, label, x, y, z, colour, size }
view.setLivePositions(x, y, z);                // frame after frame (3D physics)
view.setEnvironment({ grid: true, stars: true }); // optional, both off by default
view.setDisplay({ projection: 'orthographic', lighting: 'zenith', appearance: 'dark', exposure: 1, shadows: true });
view.select(id); view.fitAll();
```

- **Camera**: orbit around a target, perspective. Drag to orbit, Shift-drag or right-drag to pan, wheel to zoom.
- **Keyboard flight** (on the canvas): arrows orbit, W A S D move, Q and E go down and up, + and − zoom, 0 shows everything, N and P select the next and previous note (announced in the status line), Enter opens it, Escape clears the selection.
- **Picking** on the CPU: the nearest point on screen within 10 pixels, the nearer to the camera on a tie.
- **Hover**: `onHover(id)` reports changes under a mouse or pen without selecting; `null` clears the preview on leaving or replacing the data. Touch gestures do not produce hover previews.
- **Environment**: an optional opaque, procedurally gridded horizontal ground plane extending to the horizon, and a deterministic star field rendered behind the scene. The ground follows live positions and occludes notes, labels and stars behind it; stars turn with the camera but do not move with the target. Both are off by default and can also be set in the constructor via `environment`. Colours follow the theme. They do not add a continuous animation.
- **Display**: `setDisplay` and `getDisplay` select perspective (default) or orthographic projection, interior (warm, diffuse), exterior (default) or zenithal lighting, and automatic (host theme, default), dark or light appearance. Exposure ranges from 0.25 to 2 (default 1) and changes graph, grid and star brightness, not the background or text labels. Nodes cast softened, approximate shadows on other nodes and, when enabled, the ground; links and labels do not cast shadows. Set `shadows: false` to disable the extra shadow pass, for example on a slower device. Omitted `shadows` defaults to enabled. Projection does not change note positions or the camera target; orthographic zoom changes its visible area. The host can also supply `display` in the constructor.
- **Context loss**: when the GPU drops the WebGL context, drawing stops; when it is restored, the buffers are sent again.
- **Disposal** releases the buffers, the programs and the context.

The camera math (`orbitEye`, `viewProjection`, `project`, `fitOrbit`) is pure and tested; `fitOrbit` keeps every point in view.

3D maps are harder to read than 2D ones: the depth hides notes behind others and distances are seen in perspective. Offer them as a way to explore, next to the 2D map.
