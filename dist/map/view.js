/**
 * Map of notes: points placed by meaning, coloured by cluster, with each cluster's name at its
 * centre. Filtering by title words and isolating a cluster dim the rest. A legend (buttons)
 * and a table of clusters and notes give the same information without the drawing.
 *
 * Application-neutral, like RelationsView: the host gives the data, the labels in its language
 * and receives `onOpen(id)`.
 */
import { clampScale, fitCamera, keepSize, screenToWorld, worldToScreen, zoomAt } from '../render/camera.js';
import { clearCanvas } from '../render/canvas2d.js';
import { CameraMotion, VIEW_CHANGE_DELAY_MS, cameraFromState, cameraState, checkViewState, debounced, prefersReducedMotion, } from '../render/view-state.js';
import { pickNode } from '../render/hit.js';
import { readTheme } from '../render/theme.js';
import { installPinch, pinchCamera } from '../render/pinch.js';
export const DEFAULT_MAP_LABELS = {
    table: 'Clusters and their notes',
    legend: 'Clusters (select one to show it alone)',
    canvas: 'Map of the notes by meaning. Use the table below to browse it with the keyboard.',
    unstable: '(unstable)',
    shown: (shown, total) => `${shown} of ${total} notes shown`,
    selected: (label) => `Selected: ${label}`,
};
/**
 * Paul Tol's "muted" then "light" palettes (18 colours), chosen to stay distinguishable with
 * colour-blindness; beyond 18 clusters colours repeat. The cluster name is always drawn too,
 * so colour is never the only cue.
 */
export const PALETTE = [
    '#CC6677', '#332288', '#DDCC77', '#117733', '#88CCEE', '#882255', '#44AA99', '#999933', '#AA4499',
    '#77AADD', '#EE8866', '#EEDD88', '#FFAABB', '#99DDFF', '#44BB99', '#BBCC33', '#AAAA00', '#DDDDDD',
];
/**
 * Palettes of group colours, all chosen to stay distinguishable with colour-blindness:
 * `muted` (the default, `PALETTE`); `vibrant`, Paul Tol's vibrant palette, more saturated;
 * `okabe-ito`, Okabe and Ito's, with grey instead of black so that it shows on dark backgrounds.
 */
export const PALETTES = {
    muted: PALETTE,
    vibrant: ['#EE7733', '#0077BB', '#33BBEE', '#EE3377', '#CC3311', '#009988', '#BBBBBB'],
    'okabe-ito': ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#999999'],
};
export const isPaletteName = (name) => typeof name === 'string' && Object.hasOwn(PALETTES, name);
/** Colour of a group in a palette (`muted` by default); colours repeat beyond its size. */
export const colourOf = (group, palette = 'muted') => {
    const colours = PALETTES[palette];
    return colours[((group % colours.length) + colours.length) % colours.length];
};
export const MAP_CSS = `
.sa-map { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }
.sa-map-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 260px; touch-action: none; border-radius: 4px; }
.sa-map-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }
.sa-map-legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; }
.sa-map-legend button { display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; background: none; border: 1px solid transparent; border-radius: 4px; padding: 0.15rem 0.35rem; min-height: 24px; cursor: pointer; color: inherit; }
.sa-map-legend button[aria-pressed="true"] { border-color: currentColor; }
.sa-map-swatch { width: 0.8em; height: 0.8em; border-radius: 50%; flex: none; background: var(--sa-swatch); }
.sa-map-status { margin: 0; font-size: 0.85em; }
.sa-map-table { overflow: auto; max-height: 35%; }
.sa-map-table h3 { font-size: 0.95em; margin: 0.5rem 0 0.2rem; }
.sa-map-table ul { margin: 0; padding-left: 1.2rem; }
.sa-map-table button { font: inherit; color: inherit; background: none; border: none; padding: 0.1rem; min-height: 24px; cursor: pointer; text-decoration: underline; }
`;
const UNSTABLE = 0.6;
export class MapView {
    options;
    doc;
    root;
    canvas;
    legend;
    status;
    table;
    labels;
    cleanups = [];
    data = { points: [], groups: [] };
    xs = new Float32Array(0);
    ys = new Float32Array(0);
    cam = { x: 0, y: 0, scale: 1, width: 300, height: 260 };
    userMovedCamera = false;
    filter = '';
    isolated = null;
    highlightedGroup = null;
    hovered = -1;
    selected = -1;
    visible = [];
    theme;
    drag = null;
    disposed = false;
    viewChange;
    motion;
    constructor(container, options = {}) {
        this.options = options;
        this.doc = container.ownerDocument;
        const view = this.doc.defaultView;
        this.viewChange = debounced(view, VIEW_CHANGE_DELAY_MS, () => {
            if (!this.disposed)
                this.options.onViewChange?.(this.getViewState());
        });
        this.motion = new CameraMotion(view, () => this.options.reducedMotion ?? prefersReducedMotion(view), () => this.cam, (cam) => {
            this.cam = keepSize(cam, this.cam);
            this.draw();
        });
        this.labels = { ...DEFAULT_MAP_LABELS, ...options.labels };
        this.root = this.el('div', 'sa-map');
        this.canvas = this.el('canvas', 'sa-map-canvas');
        this.canvas.tabIndex = 0;
        this.canvas.setAttribute('role', 'img');
        this.canvas.setAttribute('aria-label', this.labels.canvas);
        this.legend = this.el('div', 'sa-map-legend');
        this.legend.setAttribute('role', 'group');
        this.legend.setAttribute('aria-label', this.labels.legend);
        this.status = this.el('p', 'sa-map-status');
        this.status.setAttribute('role', 'status');
        this.status.setAttribute('aria-live', 'polite');
        this.table = this.el('div', 'sa-map-table');
        this.table.setAttribute('aria-label', this.labels.table);
        this.root.append(this.canvas, this.legend, this.status, this.table);
        container.append(this.root);
        this.theme = readTheme(this.canvas);
        // Two fingers zoom and pan (installed first: it takes their events from the gestures below).
        this.cleanups.push(installPinch(this.canvas, {
            start: () => {
                this.drag = null;
                this.motion.cancel();
            },
            move: (previous, next) => {
                this.cam = pinchCamera(this.cam, previous, next);
                this.userMovedCamera = true;
                this.draw();
                this.viewChange.schedule();
            },
        }));
        this.listen(this.canvas, 'pointerdown', (e) => {
            this.drag = { x: e.clientX, y: e.clientY, moved: false };
            this.canvas.setPointerCapture(e.pointerId);
        });
        this.listen(this.canvas, 'pointermove', (e) => {
            if (this.drag) {
                const dx = e.clientX - this.drag.x;
                const dy = e.clientY - this.drag.y;
                if (!this.drag.moved && Math.hypot(dx, dy) < 4)
                    return;
                this.drag = { x: e.clientX, y: e.clientY, moved: true };
                this.motion.cancel();
                this.cam = { ...this.cam, x: this.cam.x - dx / this.cam.scale, y: this.cam.y - dy / this.cam.scale };
                this.userMovedCamera = true;
                this.draw();
                this.viewChange.schedule();
                return;
            }
            const i = this.pick(e);
            if (i !== this.hovered) {
                this.hovered = i;
                this.canvas.classList.toggle('sa-map-canvas-pointer', i >= 0);
                this.draw();
            }
        });
        this.listen(this.canvas, 'pointerup', (e) => {
            const wasClick = this.drag && !this.drag.moved;
            this.drag = null;
            if (!wasClick)
                return;
            const i = this.pick(e);
            this.select(i);
            this.viewChange.schedule();
        });
        this.listen(this.canvas, 'dblclick', (e) => {
            const i = this.pick(e);
            const p = this.data.points[i];
            if (p)
                this.options.onOpen?.(p.id);
        });
        this.listen(this.canvas, 'wheel', (e) => {
            e.preventDefault();
            const r = this.canvas.getBoundingClientRect();
            this.motion.cancel();
            this.cam = zoomAt(this.cam, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
            this.userMovedCamera = true;
            this.draw();
            this.viewChange.schedule();
        }, { passive: false });
        this.listen(this.canvas, 'keydown', (e) => { this.onKey(e); });
        const win = this.doc.defaultView;
        if (win && 'ResizeObserver' in win) {
            const observer = new win.ResizeObserver(() => {
                this.resize();
            });
            observer.observe(this.canvas);
            this.cleanups.push(() => {
                observer.disconnect();
            });
        }
        this.resize();
    }
    setData(data) {
        this.data = data;
        this.xs = Float32Array.from(data.points.map((p) => p.x));
        this.ys = Float32Array.from(data.points.map((p) => p.y));
        this.selected = -1;
        this.hovered = -1;
        if (this.isolated !== null && !data.groups.some((g) => g.id === this.isolated))
            this.isolated = null;
        this.userMovedCamera = false;
        this.renderLegend();
        this.renderTable();
        this.update();
    }
    /** Shows only the notes whose title contains all the words of `text` (accents and case ignored). */
    setFilter(text) {
        this.filter = text;
        this.update();
    }
    /** Shows one cluster alone, or every cluster with `null`. */
    isolate(group) {
        this.isolated = group;
        // Update the buttons in place, so that keyboard focus stays on the one just pressed.
        this.legend.querySelectorAll('button').forEach((b) => {
            b.setAttribute('aria-pressed', String(Number(b.dataset.group) === group));
        });
        this.update();
    }
    /** Ids of the notes shown (filter and isolation applied). */
    visibleIds() {
        return this.data.points.filter((_, i) => this.visible[i]).map((p) => p.id);
    }
    refreshTheme() {
        this.theme = readTheme(this.canvas);
        this.draw();
    }
    notifyResize() {
        this.resize();
    }
    /** Camera, selection and isolated cluster, as they are now. */
    getViewState() {
        const p = this.data.points[this.selected];
        return { version: 1, kind: 'map', camera: cameraState(this.cam), selected: p?.id ?? null, group: this.isolated };
    }
    /**
     * Restores a state from `getViewState`: the isolated cluster (an unknown one shows them all),
     * the selection (an unknown note selects nothing), then the camera as given. Throws
     * `ViewStateError` for a state of another kind or version.
     */
    setViewState(state, options = {}) {
        const s = checkViewState(state, 'map', 2);
        const group = s.group ?? null;
        this.isolate(group !== null && this.data.groups.some((g) => g.id === group) ? group : null);
        this.select(s.selected === null ? -1 : this.data.points.findIndex((p) => p.id === s.selected));
        this.userMovedCamera = true;
        this.motion.move(cameraFromState(s.camera, this.cam.width, this.cam.height), options.animate ?? false);
    }
    /** Selects a shown note and centres the view on it; false, changing nothing, if it is not shown. */
    centerOn(id, options = {}) {
        const i = this.data.points.findIndex((p) => p.id === id);
        if (i < 0 || !this.visible[i])
            return false;
        this.select(i);
        const scale = options.zoom !== undefined ? clampScale(this.fittedCamera().scale * options.zoom) : this.cam.scale;
        this.userMovedCamera = true;
        this.motion.move({ ...this.cam, x: this.xs[i], y: this.ys[i], scale }, options.animate ?? true);
        this.viewChange.schedule();
        return true;
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.viewChange.cancel();
        this.motion.cancel();
        for (const c of this.cleanups.splice(0))
            c();
        this.root.remove();
    }
    // ---- state ------------------------------------------------------------------------------
    update() {
        const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
        const words = fold(this.filter).split(/\s+/).filter(Boolean);
        this.visible = this.data.points.map((p) => (this.isolated === null || p.group === this.isolated) && words.every((w) => fold(p.label).includes(w)));
        const shown = this.visible.filter(Boolean).length;
        this.status.textContent = this.labels.shown(shown, this.data.points.length);
        for (const li of this.table.querySelectorAll('li')) {
            const i = Number(li.dataset.index);
            li.toggleAttribute('hidden', !this.visible[i]);
        }
        // Hide the clusters with no note shown.
        for (const section of this.table.querySelectorAll('section')) {
            section.toggleAttribute('hidden', !section.querySelector('li:not([hidden])'));
        }
        if (!this.userMovedCamera)
            this.fit();
        this.draw();
    }
    renderLegend() {
        this.legend.replaceChildren();
        for (const g of this.data.groups) {
            const b = this.el('button');
            b.type = 'button';
            b.dataset.group = String(g.id);
            b.setAttribute('aria-pressed', String(this.isolated === g.id));
            const swatch = this.el('span', 'sa-map-swatch');
            // Dynamic value through a CSS custom property, styled by the stylesheet.
            swatch.style.setProperty('--sa-swatch', colourOf(g.id));
            b.append(swatch, this.doc.createTextNode(g.name));
            b.addEventListener('click', () => {
                this.isolate(this.isolated === g.id ? null : g.id);
                this.viewChange.schedule();
            });
            b.addEventListener('mouseenter', () => {
                this.highlightedGroup = g.id;
                this.draw();
            });
            b.addEventListener('mouseleave', () => {
                this.highlightedGroup = null;
                this.draw();
            });
            b.addEventListener('focus', () => {
                this.highlightedGroup = g.id;
                this.draw();
            });
            b.addEventListener('blur', () => {
                this.highlightedGroup = null;
                this.draw();
            });
            this.legend.append(b);
        }
    }
    renderTable() {
        this.table.replaceChildren();
        for (const g of this.data.groups) {
            const section = this.el('section');
            const members = this.data.points.map((p, i) => ({ p, i })).filter(({ p }) => p.group === g.id);
            const title = this.el('h3');
            const unstable = g.stability !== undefined && g.stability < UNSTABLE ? ` ${this.labels.unstable}` : '';
            title.textContent = `${g.name} (${members.length})${unstable}`;
            const list = this.el('ul');
            for (const { p, i } of members) {
                const li = this.el('li');
                li.dataset.index = String(i);
                const b = this.el('button');
                b.type = 'button';
                b.textContent = p.label;
                b.addEventListener('click', () => this.options.onOpen?.(p.id));
                li.append(b);
                list.append(li);
            }
            section.append(title, list);
            this.table.append(section);
        }
    }
    // ---- drawing ----------------------------------------------------------------------------
    resize() {
        if (this.canvas.isConnected)
            this.theme = readTheme(this.canvas);
        const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
        const width = Math.max(1, this.canvas.clientWidth || this.cam.width);
        const height = Math.max(1, this.canvas.clientHeight || this.cam.height);
        this.canvas.width = Math.round(width * ratio);
        this.canvas.height = Math.round(height * ratio);
        this.cam = { ...this.cam, width, height };
        if (!this.userMovedCamera)
            this.fit();
        this.draw();
    }
    fit() {
        this.cam = this.fittedCamera();
    }
    /** Camera showing every note shown. */
    fittedCamera() {
        const keep = this.visible.some(Boolean) ? this.visible : this.data.points.map(() => true);
        const xs = Float32Array.from(this.data.points.filter((_, i) => keep[i]).map((p) => p.x));
        const ys = Float32Array.from(this.data.points.filter((_, i) => keep[i]).map((p) => p.y));
        return fitCamera(xs, ys, this.cam.width, this.cam.height, { top: 28, right: 28, bottom: 28, left: 28 });
    }
    radius(i) {
        return 2.5 + 4 * Math.sqrt(Math.max(0, Math.min(1, this.data.points[i]?.size ?? 0)));
    }
    draw() {
        if (this.disposed)
            return;
        const ctx = this.canvas.getContext('2d');
        if (!ctx)
            return;
        const { cam, theme } = this;
        const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
        ctx.save();
        clearCanvas(ctx, ratio, cam);
        const pts = this.data.points;
        const focusGroup = this.highlightedGroup;
        // Points: dimmed when filtered out or outside the highlighted cluster.
        for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const s = worldToScreen(cam, p.x, p.y);
            const on = this.visible[i] && (focusGroup === null || p.group === focusGroup);
            ctx.globalAlpha = on ? 0.9 : 0.12;
            ctx.fillStyle = colourOf(p.group);
            ctx.beginPath();
            ctx.arc(s.x, s.y, this.radius(i), 0, 2 * Math.PI);
            ctx.fill();
            if (i === this.selected || i === this.hovered) {
                ctx.globalAlpha = 1;
                ctx.strokeStyle = theme.text;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(s.x, s.y, this.radius(i) + 3, 0, 2 * Math.PI);
                ctx.stroke();
            }
        }
        // Cluster names at the centre of their visible members, larger for larger clusters.
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const boxes = [];
        const groups = [...this.data.groups].sort((a, b) => this.count(b.id) - this.count(a.id));
        const max = Math.max(1, ...groups.map((g) => this.count(g.id)));
        for (const g of groups) {
            let sx = 0;
            let sy = 0;
            let n = 0;
            pts.forEach((p, i) => {
                if (p.group !== g.id || !this.visible[i])
                    return;
                sx += p.x;
                sy += p.y;
                n++;
            });
            if (n === 0)
                continue;
            const c = worldToScreen(cam, sx / n, sy / n);
            const size = Math.round(11 + 7 * Math.sqrt(n / max));
            ctx.font = `600 ${size}px ${theme.font.replace(/^[\d.]+px\s*/, '')}`;
            const w = ctx.measureText(g.name).width;
            // Keep the name inside the frame.
            const x = Math.min(cam.width - w / 2 - 4, Math.max(w / 2 + 4, c.x));
            const y = Math.min(cam.height - size, Math.max(size, c.y));
            const box = [x - w / 2, y - size / 2, x + w / 2, y + size / 2];
            if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]))
                continue;
            boxes.push(box);
            ctx.strokeStyle = theme.background;
            ctx.lineWidth = 4;
            ctx.strokeText(g.name, x, y);
            ctx.fillStyle = theme.text;
            ctx.fillText(g.name, x, y);
        }
        // Label of the hovered or selected note.
        const focus = this.hovered >= 0 ? this.hovered : this.selected;
        const fp = pts[focus];
        if (fp) {
            const s = worldToScreen(cam, fp.x, fp.y);
            ctx.font = theme.font;
            ctx.textAlign = 'left';
            ctx.strokeStyle = theme.background;
            ctx.lineWidth = 3;
            ctx.strokeText(fp.label, s.x + this.radius(focus) + 6, s.y);
            ctx.fillStyle = theme.text;
            ctx.fillText(fp.label, s.x + this.radius(focus) + 6, s.y);
        }
        ctx.restore();
    }
    count(group) {
        let n = 0;
        this.data.points.forEach((p, i) => {
            if (p.group === group && this.visible[i])
                n++;
        });
        return n;
    }
    // ---- interaction ------------------------------------------------------------------------
    pick(e) {
        const r = this.canvas.getBoundingClientRect();
        return pickNode(this.xs, this.ys, this.cam, e.clientX - r.left, e.clientY - r.top, 12, (i) => this.visible[i] === true);
    }
    select(i) {
        this.selected = i;
        const p = this.data.points[i];
        const base = this.labels.shown(this.visible.filter(Boolean).length, this.data.points.length);
        this.status.textContent = p ? `${base}. ${this.labels.selected(p.label)}` : base;
        this.draw();
    }
    onKey(e) {
        const visible = this.data.points.map((_, i) => i).filter((i) => this.visible[i]);
        const step = 40 / this.cam.scale;
        let handled = true;
        switch (e.key) {
            case '+':
            case '=':
                this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 1.25);
                this.userMovedCamera = true;
                break;
            case '-':
                this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 0.8);
                this.userMovedCamera = true;
                break;
            case '0':
                this.userMovedCamera = false;
                this.fit();
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
            case 'ArrowUp':
            case 'ArrowDown': {
                const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                this.cam = { ...this.cam, x: this.cam.x + d[0], y: this.cam.y + d[1] };
                this.userMovedCamera = true;
                break;
            }
            case 'n':
            case 'p': {
                if (visible.length === 0)
                    break;
                const at = visible.indexOf(this.selected);
                const next = e.key === 'n' ? (at + 1) % visible.length : (at <= 0 ? visible.length : at) - 1;
                this.select(visible[next]);
                this.viewChange.schedule();
                e.preventDefault();
                return;
            }
            case 'Enter': {
                const p = this.data.points[this.selected];
                if (p)
                    this.options.onOpen?.(p.id);
                break;
            }
            case 'Escape':
                this.select(-1);
                break;
            default:
                handled = false;
        }
        if (handled) {
            e.preventDefault();
            this.draw();
            this.viewChange.schedule();
        }
    }
    // ---- helpers ----------------------------------------------------------------------------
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
    /** World coordinates under a screen point (for hosts adding their own interactions). */
    worldAt(sx, sy) {
        return screenToWorld(this.cam, sx, sy);
    }
}
//# sourceMappingURL=view.js.map