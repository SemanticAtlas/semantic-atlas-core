# Space (3D)

`SpaceView` draws the notes in three dimensions with WebGL 2: points coloured by the host, segments for the links, cluster names facing the camera and fading with distance, labels of the hovered and selected notes. The positions come from a 3D projection (`projectVault(..., { dims: 3 })`) or the 3D physics.

```ts
const view = new SpaceView(container, { labels, onSelect, onOpen });
if (!view.supported()) showMessage();         // no WebGL 2: a message is shown in the view
view.setData({ nodes, edges, areas });         // nodes: { id, label, x, y, z, colour, size }
view.setLivePositions(x, y, z);                // frame after frame (3D physics)
view.select(id); view.fitAll();
```

- **Camera**: orbit around a target, perspective. Drag to orbit, Shift-drag or right-drag to pan, wheel to zoom.
- **Keyboard flight** (on the canvas): arrows orbit, W A S D move, Q and E go down and up, + and − zoom, 0 shows everything, N and P select the next and previous note (announced in the status line), Enter opens it, Escape clears the selection.
- **Picking** on the CPU: the nearest point on screen within 10 pixels, the nearer to the camera on a tie.
- **Context loss**: when the GPU drops the WebGL context, drawing stops; when it is restored, the buffers are sent again.
- **Disposal** releases the buffers, the programs and the context.

The camera math (`orbitEye`, `viewProjection`, `project`, `fitOrbit`) is pure and tested; `fitOrbit` keeps every point in view.

3D maps are harder to read than 2D ones: the depth hides notes behind others and distances are seen in perspective. Offer them as a way to explore, next to the 2D map.
