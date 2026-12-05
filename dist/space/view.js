/**
 * The 3D space: every note as a point in three dimensions (a 3D projection or the 3D physics),
 * drawn with WebGL2 (points and segments), with an orbit camera, free flight with the keyboard,
 * cluster names facing the camera and fading with distance, and selection. A 2D canvas on top
 * draws the names and labels. Handles the loss of the WebGL context.
 *
 * Mouse: drag to orbit, Shift-drag or right-drag to pan, wheel to zoom; click selects,
 * double-click opens. Keyboard: arrows orbit, W A S D move, Q and E go down and up, + and −
 * zoom, 0 shows everything, N and P select the next and previous note, Enter opens it.
 */
import { cameraAxes, fitOrbit, MAX_PITCH, orbitEye, project, viewProjection } from './camera3d.js';
import { CAMERA_MOVE_MS, VIEW_CHANGE_DELAY_MS, checkViewState, debounced, prefersReducedMotion, } from '../render/view-state.js';
import { readTheme } from '../render/theme.js';
import { groundOccluder, groundPlane, shadowBounds, starField } from './environment.js';
import { installPinch } from '../render/pinch.js';
export const DEFAULT_SPACE_LABELS = {
    canvas: 'Space of the notes by meaning, in three dimensions',
    noWebgl: 'This device cannot draw in 3D (WebGL 2 is not available).',
    shown: (shown, total) => `${shown} notes shown of ${total}`,
    selected: (label) => `Selected: ${label}`,
};
export const DEFAULT_SPACE_DISPLAY = Object.freeze({
    projection: 'perspective', lighting: 'exterior', appearance: 'auto', exposure: 1,
});
function checkDisplay(display) {
    if (!['perspective', 'orthographic'].includes(display.projection)
        || !['interior', 'exterior', 'zenith'].includes(display.lighting)
        || !['auto', 'dark', 'light'].includes(display.appearance)
        || (display.shadows !== undefined && typeof display.shadows !== 'boolean')
        || !Number.isFinite(display.exposure) || display.exposure < 0.25 || display.exposure > 2) {
        throw new RangeError('Invalid 3D display settings');
    }
    return { ...display };
}
export const SPACE_CSS = `
.sa-space { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }
.sa-space-stage { position: relative; flex: 1 1 auto; min-height: 260px; }
.sa-space-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.sa-space-gl:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }
.sa-space-overlay { pointer-events: none; }
.sa-space-status { margin: 0; font-size: 0.85em; }
`;
const VERTEX = `#version 300 es
in vec3 position;
in vec3 colour;
in float size;
uniform mat4 viewProjection;
uniform float pointScale;
uniform float alpha;
out vec4 vColour;
out vec3 vPosition;
out float vSize;
void main() {
	gl_Position = viewProjection * vec4(position, 1.0);
	gl_PointSize = max(2.0, pointScale * size / gl_Position.w);
	vColour = vec4(colour, alpha);
	vPosition = position;
	vSize = size;
}`;
const SHADOW_LOOKUP = `
uniform sampler2D shadowMap;
uniform mat4 lightProjection;
uniform float shadowBias;
uniform bool shadowsEnabled;
float shadowAt(vec3 position) {
	if (!shadowsEnabled) return 0.0;
	vec4 clip = lightProjection * vec4(position, 1.0);
	vec3 p = clip.xyz / clip.w * 0.5 + 0.5;
	if (any(lessThan(p, vec3(0.0))) || any(greaterThan(p, vec3(1.0)))) return 0.0;
	vec2 texel = 1.0 / vec2(textureSize(shadowMap, 0));
	float shadow = 0.0;
	for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
		vec2 uv = p.xy + vec2(float(x), float(y)) * texel;
		if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0))))
			shadow += p.z - shadowBias > texture(shadowMap, uv).r ? 1.0 : 0.0;
	}
	return shadow / 9.0;
}
`;
const FRAGMENT_POINT = `#version 300 es
precision highp float;
in vec4 vColour;
in vec3 vPosition;
in float vSize;
uniform vec3 lightDirection;
uniform vec3 lightTint;
uniform vec3 cameraRight;
uniform vec3 cameraUp;
uniform vec3 cameraForward;
uniform float ambient;
uniform float exposure;
uniform float radiusScale;
uniform bool shaded;
${SHADOW_LOOKUP}
out vec4 outColour;
void main() {
	vec2 d = gl_PointCoord - vec2(0.5);
	if (dot(d, d) > 0.25) discard;
	vec3 colour = vColour.rgb;
	if (shaded) {
		vec2 xy = vec2(d.x, -d.y) * 2.0;
		vec3 normal = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
		vec3 worldNormal = cameraRight * normal.x + cameraUp * normal.y - cameraForward * normal.z;
		vec3 worldLight = cameraRight * lightDirection.x + cameraUp * lightDirection.y - cameraForward * lightDirection.z;
		// Bias toward the light by one radius so a sprite does not shadow itself.
		float light = ambient + (1.0 - ambient) * max(dot(normal, lightDirection), 0.0)
			* (1.0 - shadowAt(vPosition + (worldNormal + worldLight) * vSize * radiusScale));
		colour *= lightTint * light;
	}
	outColour = vec4(clamp(colour * exposure, 0.0, 1.0), vColour.a);
}`;
const SHADOW_VERTEX = `#version 300 es
in vec3 position;
in float size;
uniform mat4 lightProjection;
uniform float radiusScale;
uniform float mapScale;
out float radius;
void main() {
	radius = size * radiusScale;
	gl_Position = lightProjection * vec4(position, 1.0);
	gl_PointSize = max(1.0, 2.0 * radius * mapScale);
}`;
const SHADOW_FRAGMENT = `#version 300 es
precision highp float;
in float radius;
uniform float depthRange;
void main() {
	vec2 d = (gl_PointCoord - vec2(0.5)) * 2.0;
	float r2 = dot(d, d);
	if (r2 > 1.0) discard;
	gl_FragDepth = gl_FragCoord.z - radius * sqrt(1.0 - r2) / depthRange;
}`;
const FRAGMENT_LINE = `#version 300 es
precision mediump float;
in vec4 vColour;
uniform float exposure;
out vec4 outColour;
void main() { outColour = vec4(clamp(vColour.rgb * exposure, 0.0, 1.0), vColour.a); }`;
const GROUND_VERTEX = `#version 300 es
out vec2 ndc;
void main() {
	vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
	ndc = p;
	gl_Position = vec4(p, 0.0, 1.0);
}`;
const GROUND_FRAGMENT = `#version 300 es
precision highp float;
in vec2 ndc;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform vec3 right;
uniform vec3 up;
uniform vec3 forward;
uniform vec3 background;
uniform vec3 foreground;
uniform vec2 viewportScale;
uniform float planeY;
uniform float spacing;
uniform float exposure;
uniform bool orthographic;
${SHADOW_LOOKUP}
out vec4 outColour;
void main() {
	vec3 offset = right * ndc.x * viewportScale.x + up * ndc.y * viewportScale.y;
	vec3 origin = orthographic ? eye + offset : eye;
	vec3 ray = orthographic ? forward : forward + offset;
	if (abs(ray.y) < 1e-8) discard;
	float t = (planeY - origin.y) / ray.y;
	if (t <= 0.0 && !(orthographic && (planeY - eye.y) * forward.y > 0.0)) discard;
	vec3 position = origin + ray * t;
	vec4 clip = viewProjection * vec4(position, 1.0);
	if (clip.w <= 0.0) discard;
	float depth = clip.z / clip.w * 0.5 + 0.5;
	if (depth < 0.0 && !orthographic) discard;
	gl_FragDepth = clamp(depth, 0.0, 0.999999);
	vec2 cell = position.xz / spacing;
	vec2 width = max(fwidth(cell), vec2(1e-6));
	vec2 distanceToLine = abs(fract(cell - 0.5) - 0.5) / width;
	float line = 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
	line *= 1.0 - smoothstep(0.25, 1.0, max(width.x, width.y));
	vec3 floorColour = mix(background, foreground, 0.10);
	float shadow = origin.y > planeY ? shadowAt(position) : 0.0;
	outColour = vec4(clamp(mix(floorColour, foreground, 0.22 * line) * exposure * (1.0 - 0.55 * shadow), 0.0, 1.0), 1.0);
}`;
const rgb = (css) => {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(css.trim());
    if (m)
        return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
    const components = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(css.trim());
    return components ? [Number(components[1]) / 255, Number(components[2]) / 255, Number(components[3]) / 255] : [0.5, 0.5, 0.5];
};
export class SpaceView {
    options;
    doc;
    root;
    canvas;
    overlay;
    status;
    labels;
    cleanups = [];
    data = { nodes: [], edges: [] };
    xs = new Float32Array(0);
    ys = new Float32Array(0);
    zs = new Float32Array(0);
    orbit = { target: [0, 0, 0], distance: 10, yaw: 0.6, pitch: 0.35, fov: Math.PI / 3, width: 300, height: 260 };
    fitted = false;
    gl = null;
    ground = null;
    shadowScene = null;
    environment;
    display;
    theme;
    colourCache = new Map();
    selected = -1;
    hovered = -1;
    drag = null;
    frame = null;
    disposed = false;
    viewChange;
    moveFrame = null;
    constructor(container, options = {}) {
        this.options = options;
        this.doc = container.ownerDocument;
        this.environment = { grid: options.environment?.grid ?? false, stars: options.environment?.stars ?? false };
        this.display = checkDisplay(options.display ?? DEFAULT_SPACE_DISPLAY);
        this.viewChange = debounced(this.doc.defaultView, VIEW_CHANGE_DELAY_MS, () => {
            if (!this.disposed)
                this.options.onViewChange?.(this.getViewState());
        });
        this.labels = { ...DEFAULT_SPACE_LABELS, ...options.labels };
        this.root = this.el('div', 'sa-space');
        const stage = this.el('div', 'sa-space-stage');
        this.canvas = this.el('canvas', 'sa-space-gl');
        this.canvas.tabIndex = 0;
        this.canvas.setAttribute('role', 'img');
        this.canvas.setAttribute('aria-label', this.labels.canvas);
        this.overlay = this.el('canvas', 'sa-space-overlay');
        this.overlay.setAttribute('aria-hidden', 'true');
        stage.append(this.canvas, this.overlay);
        this.status = this.el('p', 'sa-space-status');
        this.status.setAttribute('role', 'status');
        this.status.setAttribute('aria-live', 'polite');
        this.root.append(stage, this.status);
        container.append(this.root);
        this.theme = readTheme(this.canvas);
        this.initGl();
        const lost = (e) => {
            e.preventDefault();
            this.gl = null;
        };
        const restored = () => {
            this.initGl();
            this.upload();
            this.requestDraw();
        };
        this.canvas.addEventListener('webglcontextlost', lost);
        this.canvas.addEventListener('webglcontextrestored', restored);
        this.cleanups.push(() => {
            this.canvas.removeEventListener('webglcontextlost', lost);
            this.canvas.removeEventListener('webglcontextrestored', restored);
        });
        this.listen(this.canvas, 'contextmenu', (e) => {
            e.preventDefault();
        });
        // Two fingers bring the camera closer or further, and pan (installed first: it takes their events).
        this.cleanups.push(installPinch(this.canvas, {
            start: () => {
                this.drag = null;
                if (this.moveFrame !== null)
                    this.doc.defaultView?.cancelAnimationFrame(this.moveFrame);
                this.moveFrame = null;
            },
            move: (previous, next) => {
                if (previous.distance >= 1 && next.distance >= 1)
                    this.zoom(previous.distance / next.distance);
                if (next.x !== previous.x || next.y !== previous.y)
                    this.pan(-(next.x - previous.x), next.y - previous.y);
            },
        }));
        this.listen(this.canvas, 'pointerdown', (e) => {
            this.setHovered(-1);
            this.canvas.setPointerCapture(e.pointerId);
            this.drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2, moved: false };
        });
        this.listen(this.canvas, 'pointermove', (e) => {
            if (this.drag) {
                const dx = e.clientX - this.drag.x;
                const dy = e.clientY - this.drag.y;
                if (!this.drag.moved && Math.hypot(dx, dy) < 4)
                    return;
                this.drag = { ...this.drag, x: e.clientX, y: e.clientY, moved: true };
                if (this.drag.pan)
                    this.pan(-dx, dy);
                else
                    this.rotate(-dx * 0.008, dy * 0.008);
                return;
            }
            const i = e.pointerType === 'touch' ? -1 : this.pick(e);
            if (i !== this.hovered) {
                this.setHovered(i);
                this.requestDraw();
            }
        });
        this.listen(this.canvas, 'pointerleave', () => {
            this.setHovered(-1);
            this.requestDraw();
        });
        this.listen(this.canvas, 'pointerup', (e) => {
            const click = this.drag && !this.drag.moved;
            this.drag = null;
            if (click)
                this.selectIndex(this.pick(e));
        });
        this.listen(this.canvas, 'dblclick', (e) => {
            const n = this.data.nodes[this.pick(e)];
            if (n)
                this.options.onOpen?.(n.id);
        });
        this.listen(this.canvas, 'wheel', (e) => {
            e.preventDefault();
            this.zoom(Math.exp(e.deltaY * 0.0015));
        }, { passive: false });
        this.listen(this.canvas, 'keydown', (e) => {
            this.onKey(e);
        });
        const win = this.doc.defaultView;
        if (win && 'ResizeObserver' in win) {
            const observer = new win.ResizeObserver(() => {
                this.resize();
            });
            observer.observe(stage);
            this.cleanups.push(() => {
                observer.disconnect();
            });
        }
        this.resize();
    }
    /** False when WebGL 2 is not available (a message is shown instead). */
    supported() {
        return this.gl !== null;
    }
    setData(data) {
        const selectedId = this.data.nodes[this.selected]?.id;
        this.setHovered(-1);
        this.data = data;
        this.xs = Float32Array.from(data.nodes, (n) => n.x);
        this.ys = Float32Array.from(data.nodes, (n) => n.y);
        this.zs = Float32Array.from(data.nodes, (n) => n.z);
        this.ground = groundPlane(this.xs, this.ys, this.zs);
        this.shadowScene = shadowBounds(this.xs, this.ys, this.zs);
        this.selected = selectedId === undefined ? -1 : data.nodes.findIndex((n) => n.id === selectedId);
        this.hovered = -1;
        if (!this.fitted)
            this.fitAll();
        this.upload();
        this.announce();
        this.requestDraw();
    }
    setHovered(index) {
        if (index === this.hovered)
            return;
        this.hovered = index;
        this.options.onHover?.(this.data.nodes[index]?.id ?? null);
    }
    /** Positions computed elsewhere, frame after frame (3D physics). */
    setLivePositions(xs, ys, zs) {
        if (xs.length !== this.data.nodes.length)
            return;
        this.xs.set(xs);
        this.ys.set(ys);
        this.zs.set(zs);
        this.uploadPositions();
        this.ground = groundPlane(this.xs, this.ys, this.zs);
        this.shadowScene = shadowBounds(this.xs, this.ys, this.zs);
        this.requestDraw();
    }
    setEnvironment(environment) {
        this.environment = { ...environment };
        this.uploadEnvironment();
        this.requestDraw();
    }
    getEnvironment() {
        return { ...this.environment };
    }
    setDisplay(display) {
        const next = checkDisplay(display);
        const recolour = next.appearance !== this.display.appearance;
        this.display = next;
        if (recolour)
            this.upload();
        this.requestDraw();
    }
    getDisplay() {
        return { ...this.display };
    }
    fitAll() {
        this.orbit = fitOrbit(this.xs, this.ys, this.zs, this.orbit);
        this.fitted = this.data.nodes.length > 0;
        this.requestDraw();
    }
    select(id) {
        this.selectIndex(id === null ? -1 : this.data.nodes.findIndex((n) => n.id === id), false);
        const i = this.selected;
        if (i >= 0) {
            this.orbit = { ...this.orbit, target: [this.xs[i], this.ys[i], this.zs[i]] };
            this.requestDraw();
        }
    }
    /** Orbit camera and selection, as they are now. */
    getViewState() {
        const o = this.orbit;
        return {
            version: 1,
            kind: 'space',
            camera: { target: [o.target[0], o.target[1], o.target[2]], distance: o.distance, yaw: o.yaw, pitch: o.pitch },
            selected: this.data.nodes[this.selected]?.id ?? null,
        };
    }
    /**
     * Restores a state from `getViewState`: the selection (an unknown note selects nothing), then
     * the camera as given. Throws `ViewStateError` for a state of another kind or version.
     */
    setViewState(state, options = {}) {
        const s = checkViewState(state, 'space', 3);
        this.selectIndex(s.selected === null ? -1 : this.data.nodes.findIndex((n) => n.id === s.selected), false);
        const c = s.camera;
        this.fitted = true;
        this.moveOrbit({ ...this.orbit, target: [c.target[0], c.target[1], c.target[2]], distance: c.distance, yaw: c.yaw, pitch: c.pitch }, options.animate ?? false);
    }
    /** Selects a note and turns the orbit around it; false, changing nothing, for an unknown note. */
    centerOn(id, options = {}) {
        const i = this.data.nodes.findIndex((n) => n.id === id);
        if (i < 0)
            return false;
        this.selectIndex(i);
        const distance = options.zoom !== undefined ? fitOrbit(this.xs, this.ys, this.zs, this.orbit).distance / options.zoom : this.orbit.distance;
        this.moveOrbit({ ...this.orbit, target: [this.xs[i], this.ys[i], this.zs[i]], distance }, options.animate ?? true);
        this.viewChange.schedule();
        return true;
    }
    /** Sets the orbit, smoothly unless motion is reduced. */
    moveOrbit(to, animate) {
        const win = this.doc.defaultView;
        if (this.moveFrame !== null)
            win?.cancelAnimationFrame(this.moveFrame);
        this.moveFrame = null;
        if (!win || !animate || (this.options.reducedMotion ?? prefersReducedMotion(win))) {
            this.orbit = to;
            this.requestDraw();
            return;
        }
        const from = this.orbit;
        const start = win.performance.now();
        const step = () => {
            const t = Math.min(1, (win.performance.now() - start) / CAMERA_MOVE_MS);
            const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
            this.orbit = {
                ...to,
                target: [0, 1, 2].map((k) => from.target[k] + (to.target[k] - from.target[k]) * e),
                distance: from.distance * (to.distance / from.distance) ** e,
                yaw: from.yaw + (to.yaw - from.yaw) * e,
                pitch: from.pitch + (to.pitch - from.pitch) * e,
            };
            this.requestDraw();
            this.moveFrame = t < 1 ? win.requestAnimationFrame(step) : null;
        };
        this.moveFrame = win.requestAnimationFrame(step);
    }
    refreshTheme() {
        this.theme = readTheme(this.canvas);
        this.colourCache.clear();
        this.upload();
        this.requestDraw();
    }
    displayTheme() {
        if (this.display.appearance === 'auto')
            return this.theme;
        const dark = this.display.appearance === 'dark';
        return { ...this.theme, background: dark ? '#111827' : '#f8fafc', text: dark ? '#e5e7eb' : '#1f2937', edge: dark ? '#9ca3af' : '#6b7280' };
    }
    themeColour(colour) {
        const cached = this.colourCache.get(colour);
        if (cached)
            return cached;
        const probe = this.doc.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
        probe.style.color = colour;
        this.root.append(probe);
        const resolved = this.doc.defaultView?.getComputedStyle(probe).color || colour;
        probe.remove();
        const value = rgb(resolved);
        this.colourCache.set(colour, value);
        return value;
    }
    notifyResize() {
        this.resize();
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.viewChange.cancel();
        if (this.moveFrame !== null)
            this.doc.defaultView?.cancelAnimationFrame(this.moveFrame);
        if (this.frame !== null)
            this.doc.defaultView?.cancelAnimationFrame(this.frame);
        for (const c of this.cleanups.splice(0))
            c();
        if (this.gl) {
            const { gl } = this.gl;
            for (const b of this.gl.buffers)
                gl.deleteBuffer(b);
            for (const vao of [this.gl.pointVao, this.gl.lineVao, this.gl.gridVao, this.gl.starVao])
                gl.deleteVertexArray(vao);
            gl.deleteProgram(this.gl.points);
            gl.deleteProgram(this.gl.lines);
            gl.deleteProgram(this.gl.ground);
            gl.deleteProgram(this.gl.shadow);
            gl.deleteFramebuffer(this.gl.shadowFramebuffer);
            gl.deleteTexture(this.gl.shadowTexture);
            gl.getExtension('WEBGL_lose_context')?.loseContext();
            this.gl = null;
        }
        this.root.remove();
    }
    // ---- WebGL --------------------------------------------------------------------------------
    initGl() {
        const gl = this.canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: false });
        if (!gl) {
            this.status.textContent = this.labels.noWebgl;
            return;
        }
        const shader = (type, src) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
                throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
            return s;
        };
        const program = (fragment, vertex = VERTEX) => {
            const p = gl.createProgram();
            gl.attachShader(p, shader(gl.VERTEX_SHADER, vertex));
            gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fragment));
            gl.bindAttribLocation(p, 0, 'position');
            gl.bindAttribLocation(p, 1, 'colour');
            gl.bindAttribLocation(p, 2, 'size');
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS))
                throw new Error(gl.getProgramInfoLog(p) ?? 'program');
            return p;
        };
        const shadowFramebuffer = gl.createFramebuffer();
        const shadowTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, 1024, 1024, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFramebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTexture, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
            throw new Error('Cannot create the 3D shadow framebuffer');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this.gl = {
            gl,
            points: program(FRAGMENT_POINT),
            lines: program(FRAGMENT_LINE),
            ground: program(GROUND_FRAGMENT, GROUND_VERTEX),
            shadow: program(SHADOW_FRAGMENT, SHADOW_VERTEX),
            shadowFramebuffer,
            shadowTexture,
            pointVao: gl.createVertexArray(),
            lineVao: gl.createVertexArray(),
            gridVao: gl.createVertexArray(),
            starVao: gl.createVertexArray(),
            buffers: Array.from({ length: 10 }, () => gl.createBuffer()),
            lineCount: 0,
            starCount: 0,
        };
    }
    attribute(vao, buffer, location, components, data) {
        const gl = this.gl.gl;
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, components, gl.FLOAT, false, 0, 0);
    }
    positionsArray() {
        const n = this.data.nodes.length;
        const out = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            out[3 * i] = this.xs[i];
            out[3 * i + 1] = this.ys[i];
            out[3 * i + 2] = this.zs[i];
        }
        return out;
    }
    lineArrays() {
        const edges = this.data.edges;
        const positions = new Float32Array(edges.length * 6);
        const colours = new Float32Array(edges.length * 6);
        const c = this.themeColour(this.displayTheme().edge);
        edges.forEach((e, k) => {
            for (const [j, i] of [
                [0, e.a],
                [1, e.b],
            ]) {
                positions.set([this.xs[i], this.ys[i], this.zs[i]], k * 6 + j * 3);
                colours.set(c, k * 6 + j * 3);
            }
        });
        return { positions, colours };
    }
    /** Sends everything to the GPU (after setData or a restored context). */
    upload() {
        if (!this.gl)
            return;
        const [pos, col, size, linePos, lineCol] = this.gl.buffers;
        const nodes = this.data.nodes;
        this.attribute(this.gl.pointVao, pos, 0, 3, this.positionsArray());
        this.attribute(this.gl.pointVao, col, 1, 3, Float32Array.from(nodes.flatMap((n) => rgb(n.colour))));
        this.attribute(this.gl.pointVao, size, 2, 1, Float32Array.from(nodes, (n) => 0.6 + Math.sqrt(Math.max(0, Math.min(1, n.size)))));
        const lines = this.lineArrays();
        this.attribute(this.gl.lineVao, linePos, 0, 3, lines.positions);
        this.attribute(this.gl.lineVao, lineCol, 1, 3, lines.colours);
        this.gl.lineCount = this.data.edges.length * 2;
        this.uploadEnvironment();
        this.gl.gl.bindVertexArray(null);
    }
    uploadEnvironment() {
        if (!this.gl)
            return;
        if (this.environment.stars) {
            const stars = starField();
            const c = this.themeColour(this.displayTheme().text);
            this.attribute(this.gl.starVao, this.gl.buffers[7], 0, 3, stars);
            this.attribute(this.gl.starVao, this.gl.buffers[8], 1, 3, Float32Array.from({ length: stars.length }, (_, i) => c[i % 3]));
            this.attribute(this.gl.starVao, this.gl.buffers[9], 2, 1, Float32Array.from({ length: stars.length / 3 }, (_, i) => 0.7 + (i % 5) * 0.18));
            this.gl.starCount = stars.length / 3;
        }
        else
            this.gl.starCount = 0;
        this.gl.gl.bindVertexArray(null);
    }
    uploadPositions() {
        if (!this.gl)
            return;
        const { gl } = this.gl;
        const [pos, , , linePos] = this.gl.buffers;
        gl.bindBuffer(gl.ARRAY_BUFFER, pos);
        gl.bufferData(gl.ARRAY_BUFFER, this.positionsArray(), gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, linePos);
        gl.bufferData(gl.ARRAY_BUFFER, this.lineArrays().positions, gl.DYNAMIC_DRAW);
    }
    // ---- drawing ------------------------------------------------------------------------------
    requestDraw() {
        const win = this.doc.defaultView;
        if (!win || this.frame !== null || this.disposed)
            return;
        this.frame = win.requestAnimationFrame(() => {
            this.frame = null;
            this.draw();
        });
    }
    resize() {
        const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
        const width = Math.max(1, this.canvas.clientWidth || this.orbit.width);
        const height = Math.max(1, this.canvas.clientHeight || this.orbit.height);
        for (const c of [this.canvas, this.overlay]) {
            c.width = Math.round(width * ratio);
            c.height = Math.round(height * ratio);
        }
        this.orbit = { ...this.orbit, width, height };
        if (this.canvas.isConnected) {
            this.theme = readTheme(this.canvas);
            this.colourCache.clear();
            this.upload();
        }
        this.requestDraw();
    }
    draw() {
        if (this.disposed)
            return;
        const m = viewProjection(this.orbit, this.display.projection);
        const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
        if (this.gl) {
            const { gl } = this.gl;
            const light = this.display.lighting === 'interior' ? [0.5, 0.7, 0.5] : this.display.lighting === 'zenith' ? [0, Math.sin(MAX_PITCH), Math.cos(MAX_PITCH)] : [0.7, 1, 0.4];
            const length = Math.hypot(...light);
            const radiusScale = 7 * this.orbit.distance * Math.tan(this.orbit.fov / 2) / Math.max(1, this.orbit.height);
            const lightDistance = Math.max((this.shadowScene?.span ?? 0.001) * 2.5, radiusScale * 5);
            const lightOrbit = {
                target: this.shadowScene?.center ?? [0, 0, 0], distance: lightDistance,
                yaw: Math.atan2(light[0], light[2]), pitch: Math.asin(light[1] / length),
                fov: Math.PI / 2, width: 1024, height: 1024,
            };
            const lightMatrix = viewProjection(lightOrbit, 'orthographic');
            const depthRange = lightDistance * 100 + 1 - Math.max(lightDistance / 1000, 1e-4);
            const shadows = this.display.shadows !== false && this.shadowScene !== null && this.data.nodes.length > 0;
            if (shadows) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, this.gl.shadowFramebuffer);
                gl.viewport(0, 0, 1024, 1024);
                gl.enable(gl.DEPTH_TEST);
                gl.disable(gl.BLEND);
                gl.depthMask(true);
                gl.clear(gl.DEPTH_BUFFER_BIT);
                gl.useProgram(this.gl.shadow);
                gl.uniformMatrix4fv(gl.getUniformLocation(this.gl.shadow, 'lightProjection'), false, lightMatrix);
                gl.uniform1f(gl.getUniformLocation(this.gl.shadow, 'radiusScale'), radiusScale);
                gl.uniform1f(gl.getUniformLocation(this.gl.shadow, 'mapScale'), 1024 / (2 * lightDistance));
                gl.uniform1f(gl.getUniformLocation(this.gl.shadow, 'depthRange'), depthRange);
                gl.bindVertexArray(this.gl.pointVao);
                gl.drawArrays(gl.POINTS, 0, this.data.nodes.length);
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            }
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            const bg = this.themeColour(this.displayTheme().background);
            gl.clearColor(bg[0], bg[1], bg[2], 1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.gl.shadowTexture);
            const shadowUniforms = (p) => {
                gl.uniform1i(gl.getUniformLocation(p, 'shadowsEnabled'), shadows ? 1 : 0);
                gl.uniform1i(gl.getUniformLocation(p, 'shadowMap'), 0);
                gl.uniformMatrix4fv(gl.getUniformLocation(p, 'lightProjection'), false, lightMatrix);
                gl.uniform1f(gl.getUniformLocation(p, 'shadowBias'), 2 * lightDistance / 1024 * 0.85 / depthRange);
            };
            const uniforms = (p, alpha, matrix = m, pointScale = 7 * ratio * (this.display.projection === 'perspective' ? this.orbit.distance : 1)) => {
                gl.useProgram(p);
                gl.uniformMatrix4fv(gl.getUniformLocation(p, 'viewProjection'), false, matrix);
                gl.uniform1f(gl.getUniformLocation(p, 'pointScale'), pointScale);
                gl.uniform1f(gl.getUniformLocation(p, 'alpha'), alpha);
                gl.uniform1f(gl.getUniformLocation(p, 'exposure'), this.display.exposure);
            };
            if (this.gl.starCount > 0) {
                gl.disable(gl.DEPTH_TEST);
                gl.depthMask(false);
                const sky = viewProjection({ ...this.orbit, target: [0, 0, 0], distance: 1 });
                uniforms(this.gl.points, 0.4, sky, 120 * ratio);
                gl.uniform1i(gl.getUniformLocation(this.gl.points, 'shaded'), 0);
                gl.bindVertexArray(this.gl.starVao);
                gl.drawArrays(gl.POINTS, 0, this.gl.starCount);
                gl.depthMask(true);
                gl.enable(gl.DEPTH_TEST);
            }
            if (this.environment.grid && this.ground) {
                const p = this.gl.ground;
                const { right, up, forward } = cameraAxes(this.orbit);
                const eye = orbitEye(this.orbit);
                const foreground = this.themeColour(this.displayTheme().text);
                const scale = Math.tan(this.orbit.fov / 2) * (this.display.projection === 'orthographic' ? this.orbit.distance : 1);
                gl.useProgram(p);
                shadowUniforms(p);
                gl.uniformMatrix4fv(gl.getUniformLocation(p, 'viewProjection'), false, m);
                for (const [name, value] of [['eye', eye], ['right', right], ['up', up], ['forward', forward], ['background', bg], ['foreground', foreground]]) {
                    gl.uniform3f(gl.getUniformLocation(p, name), ...value);
                }
                gl.uniform2f(gl.getUniformLocation(p, 'viewportScale'), scale * this.orbit.width / Math.max(1, this.orbit.height), scale);
                gl.uniform1f(gl.getUniformLocation(p, 'planeY'), this.ground.y);
                gl.uniform1f(gl.getUniformLocation(p, 'spacing'), this.ground.spacing);
                gl.uniform1f(gl.getUniformLocation(p, 'exposure'), this.display.exposure);
                gl.uniform1i(gl.getUniformLocation(p, 'orthographic'), this.display.projection === 'orthographic' ? 1 : 0);
                gl.bindVertexArray(this.gl.gridVao);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
            if (this.gl.lineCount > 0) {
                uniforms(this.gl.lines, 0.35);
                gl.bindVertexArray(this.gl.lineVao);
                gl.drawArrays(gl.LINES, 0, this.gl.lineCount);
            }
            uniforms(this.gl.points, 0.95);
            shadowUniforms(this.gl.points);
            const { right, up, forward } = cameraAxes(this.orbit);
            const dot = (v) => (v[0] * light[0] + v[1] * light[1] + v[2] * light[2]) / length;
            gl.uniform3f(gl.getUniformLocation(this.gl.points, 'lightDirection'), dot(right), dot(up), -dot(forward));
            gl.uniform3f(gl.getUniformLocation(this.gl.points, 'cameraRight'), ...right);
            gl.uniform3f(gl.getUniformLocation(this.gl.points, 'cameraUp'), ...up);
            gl.uniform3f(gl.getUniformLocation(this.gl.points, 'cameraForward'), ...forward);
            gl.uniform1f(gl.getUniformLocation(this.gl.points, 'radiusScale'), radiusScale);
            const tint = this.display.lighting === 'interior' ? [1, 0.92, 0.82] : [1, 1, 1];
            gl.uniform3f(gl.getUniformLocation(this.gl.points, 'lightTint'), tint[0], tint[1], tint[2]);
            gl.uniform1f(gl.getUniformLocation(this.gl.points, 'ambient'), this.display.lighting === 'interior' ? 0.75 : this.display.lighting === 'zenith' ? 0.28 : 0.48);
            gl.uniform1i(gl.getUniformLocation(this.gl.points, 'shaded'), 1);
            gl.bindVertexArray(this.gl.pointVao);
            gl.drawArrays(gl.POINTS, 0, this.data.nodes.length);
            gl.bindVertexArray(null);
        }
        this.drawOverlay(m, ratio);
    }
    /** Cluster names (facing the camera, fading with distance) and the focused labels. */
    drawOverlay(m, ratio) {
        const ctx = this.overlay.getContext('2d');
        if (!ctx)
            return;
        const theme = this.displayTheme();
        const { width, height } = this.orbit;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const family = theme.font.replace(/^[\d.]+px\s*/, '');
        const boxes = [];
        const occluded = this.occlusionTest();
        const areas = (this.data.areas ?? []).filter((a) => a.members.length > 0).sort((a, b) => b.members.length - a.members.length);
        const biggest = Math.max(1, ...areas.map((a) => a.members.length));
        for (const a of areas) {
            let x = 0;
            let y = 0;
            let z = 0;
            for (const i of a.members) {
                x += this.xs[i];
                y += this.ys[i];
                z += this.zs[i];
            }
            const n = a.members.length;
            const point = [x / n, y / n, z / n];
            if (occluded(point))
                continue;
            const s = project(m, point, width, height);
            if (!s.visible)
                continue;
            const size = Math.round(11 + 6 * Math.sqrt(n / biggest));
            ctx.font = `600 ${size}px ${family}`;
            const w = ctx.measureText(a.name).width;
            const px = Math.min(width - w / 2 - 4, Math.max(w / 2 + 4, s.x));
            const py = Math.min(height - size, Math.max(size, s.y));
            const box = [px - w / 2, py - size / 2, px + w / 2, py + size / 2];
            if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]))
                continue;
            boxes.push(box);
            // Farther names fade.
            ctx.globalAlpha = Math.max(0.25, Math.min(1, 1.6 - s.depth ** 8));
            ctx.strokeStyle = theme.background;
            ctx.lineWidth = 4;
            ctx.strokeText(a.name, px, py);
            ctx.fillStyle = theme.text;
            ctx.fillText(a.name, px, py);
        }
        ctx.globalAlpha = 1;
        ctx.font = theme.font;
        ctx.textAlign = 'left';
        for (const i of new Set([this.hovered, this.selected].filter((k) => k >= 0))) {
            const point = [this.xs[i], this.ys[i], this.zs[i]];
            if (occluded(point))
                continue;
            const s = project(m, point, width, height);
            if (!s.visible)
                continue;
            ctx.strokeStyle = theme.text;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(s.x, s.y, 8, 0, 2 * Math.PI);
            ctx.stroke();
            const label = this.data.nodes[i].label;
            ctx.strokeStyle = theme.background;
            ctx.lineWidth = 3;
            ctx.strokeText(label, s.x + 12, s.y);
            ctx.fillStyle = theme.text;
            ctx.fillText(label, s.x + 12, s.y);
        }
    }
    // ---- interaction --------------------------------------------------------------------------
    occlusionTest() {
        return this.environment.grid && this.ground
            ? groundOccluder(this.ground, this.orbit, this.display.projection)
            : () => false;
    }
    rotate(dYaw, dPitch) {
        this.orbit = { ...this.orbit, yaw: this.orbit.yaw + dYaw, pitch: Math.max(-1.5, Math.min(1.5, this.orbit.pitch + dPitch)) };
        this.requestDraw();
        this.viewChange.schedule();
    }
    zoom(factor) {
        this.orbit = { ...this.orbit, distance: Math.max(1e-3, this.orbit.distance * factor) };
        this.requestDraw();
        this.viewChange.schedule();
    }
    /** Moves the target in the screen plane (pixels). */
    pan(dx, dy) {
        const { right, up } = cameraAxes(this.orbit);
        const k = (this.orbit.distance * Math.tan(this.orbit.fov / 2) * 2) / this.orbit.height;
        const t = this.orbit.target;
        this.orbit = { ...this.orbit, target: [t[0] + (right[0] * dx + up[0] * dy) * k, t[1] + (right[1] * dx + up[1] * dy) * k, t[2] + (right[2] * dx + up[2] * dy) * k] };
        this.requestDraw();
        this.viewChange.schedule();
    }
    /** Flies forward (towards the target direction) by a share of the distance. */
    fly(forwardShare, rightShare, upShare) {
        const { right, up, forward } = cameraAxes(this.orbit);
        const d = this.orbit.distance;
        const t = this.orbit.target;
        this.orbit = {
            ...this.orbit,
            target: [0, 1, 2].map((k) => t[k] + (forward[k] * forwardShare + right[k] * rightShare + up[k] * upShare) * d),
        };
        this.requestDraw();
        this.viewChange.schedule();
    }
    pick(e) {
        const r = this.canvas.getBoundingClientRect();
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        const m = viewProjection(this.orbit, this.display.projection);
        const occluded = this.occlusionTest();
        let best = -1;
        let bestScore = Infinity;
        for (let i = 0; i < this.data.nodes.length; i++) {
            const point = [this.xs[i], this.ys[i], this.zs[i]];
            if (occluded(point))
                continue;
            const s = project(m, point, this.orbit.width, this.orbit.height);
            if (!s.visible)
                continue;
            const d = Math.hypot(s.x - sx, s.y - sy);
            // Nearest on screen, the nearer to the camera on a tie.
            if (d <= 10 && d + s.depth < bestScore) {
                bestScore = d + s.depth;
                best = i;
            }
        }
        return best;
    }
    announce() {
        const n = this.data.nodes.length;
        const base = this.labels.shown(n, n);
        const sel = this.data.nodes[this.selected];
        if (this.gl)
            this.status.textContent = sel ? `${base}. ${this.labels.selected(sel.label)}` : base;
    }
    selectIndex(i, notify = true) {
        const changed = i !== this.selected;
        this.selected = i;
        this.announce();
        this.requestDraw();
        if (changed && notify) {
            this.options.onSelect?.(this.data.nodes[i]?.id ?? null);
            this.viewChange.schedule();
        }
    }
    onKey(e) {
        const step = 0.1;
        let handled = true;
        switch (e.key) {
            case 'ArrowLeft':
                this.rotate(-step, 0);
                break;
            case 'ArrowRight':
                this.rotate(step, 0);
                break;
            case 'ArrowUp':
                this.rotate(0, step);
                break;
            case 'ArrowDown':
                this.rotate(0, -step);
                break;
            case 'w':
                this.fly(0.1, 0, 0);
                break;
            case 's':
                this.fly(-0.1, 0, 0);
                break;
            case 'a':
                this.fly(0, -0.1, 0);
                break;
            case 'd':
                this.fly(0, 0.1, 0);
                break;
            case 'q':
                this.fly(0, 0, -0.1);
                break;
            case 'e':
                this.fly(0, 0, 0.1);
                break;
            case '+':
            case '=':
                this.zoom(0.8);
                break;
            case '-':
                this.zoom(1.25);
                break;
            case '0':
                this.fitAll();
                break;
            case 'n':
            case 'p': {
                const n = this.data.nodes.length;
                if (n === 0)
                    break;
                const next = e.key === 'n' ? (this.selected + 1) % n : (this.selected <= 0 ? n : this.selected) - 1;
                this.select(this.data.nodes[next].id);
                this.options.onSelect?.(this.data.nodes[next].id);
                this.viewChange.schedule();
                break;
            }
            case 'Enter': {
                const node = this.data.nodes[this.selected];
                if (node)
                    this.options.onOpen?.(node.id);
                break;
            }
            case 'Escape':
                this.selectIndex(-1);
                break;
            default:
                handled = false;
        }
        if (handled)
            e.preventDefault();
    }
    // ---- helpers ------------------------------------------------------------------------------
    el(tag, cls) {
        const el = this.doc.createElement(tag);
        if (cls)
            el.className = cls;
        return el;
    }
    listen(target, type, handler, options) {
        target.addEventListener(type, handler, options);
        this.cleanups.push(() => {
            target.removeEventListener(type, handler, options);
        });
    }
}
//# sourceMappingURL=view.js.map