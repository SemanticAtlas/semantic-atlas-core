import { clampScale } from './camera.js';
/** Thrown by `setViewState` for a state of another kind or version. */
export class ViewStateError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ViewStateError';
    }
}
const finite = (...xs) => xs.every((x) => typeof x === 'number' && Number.isFinite(x));
/** Checks the shape of a state given to a view of `kind`; throws `ViewStateError` otherwise. */
export function checkViewState(state, kind, dims) {
    const s = state;
    if (!s || typeof s !== 'object')
        throw new ViewStateError('Not a view state');
    if (s.version !== 1)
        throw new ViewStateError(`View state version ${String(s.version)}, expected 1`);
    if (s.kind !== kind)
        throw new ViewStateError(`View state of a ${String(s.kind)} view, not of a ${kind} view`);
    const c = s.camera;
    const ok = dims === 2
        ? !!c && finite(c.x, c.y, c.scale, c.width, c.height) && c.scale > 0 && c.width > 0 && c.height > 0
        : !!c && Array.isArray(c.target) && c.target.length === 3 && finite(...c.target, c.distance, c.yaw, c.pitch) && c.distance > 0;
    if (!ok)
        throw new ViewStateError(`Invalid camera for a ${kind} view`);
    if (s.selected !== null && typeof s.selected !== 'string')
        throw new ViewStateError('Invalid selection');
    return s;
}
/** The camera of a 2D view as a state. */
export function cameraState(cam) {
    return { x: cam.x, y: cam.y, scale: cam.scale, width: cam.width, height: cam.height };
}
/** The 2D camera of a state in a view of this size: the same area stays visible. */
export function cameraFromState(state, width, height) {
    const factor = Math.min(width / state.width, height / state.height);
    return { x: state.x, y: state.y, scale: clampScale(state.scale * factor), width, height };
}
/** Calls `emit` once `delayMs` after the last call of the returned function (end of a gesture). */
export function debounced(win, delayMs, emit) {
    let timer = null;
    return {
        schedule() {
            if (!win)
                return;
            if (timer !== null)
                win.clearTimeout(timer);
            timer = win.setTimeout(() => {
                timer = null;
                emit();
            }, delayMs);
        },
        cancel() {
            if (timer !== null)
                win?.clearTimeout(timer);
            timer = null;
        },
    };
}
/** Delay of `sa-viewchange` after the last change. */
export const VIEW_CHANGE_DELAY_MS = 300;
/** Duration of an animated camera move. */
export const CAMERA_MOVE_MS = 350;
/** Moves a 2D camera smoothly to `to` (ease in-out), calling `apply` each frame; returns a cancel function. */
export function animateCamera(win, from, to, apply, done) {
    if (!win) {
        apply(to);
        done();
        return () => undefined;
    }
    const start = win.performance.now();
    let frame = null;
    const step = () => {
        const t = Math.min(1, (win.performance.now() - start) / CAMERA_MOVE_MS);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        // Zoom moves geometrically, so that it looks even.
        apply({
            ...to,
            x: from.x + (to.x - from.x) * e,
            y: from.y + (to.y - from.y) * e,
            scale: from.scale * (to.scale / from.scale) ** e,
        });
        if (t < 1)
            frame = win.requestAnimationFrame(step);
        else {
            frame = null;
            done();
        }
    };
    frame = win.requestAnimationFrame(step);
    return () => {
        if (frame !== null)
            win.cancelAnimationFrame(frame);
        frame = null;
    };
}
/** Moves a 2D camera at once or smoothly, cancelling a move still running. */
export class CameraMotion {
    win;
    reducedMotion;
    get;
    set;
    cancelMove = null;
    constructor(win, reducedMotion, get, set) {
        this.win = win;
        this.reducedMotion = reducedMotion;
        this.get = get;
        this.set = set;
    }
    move(to, animate) {
        this.cancel();
        if (!animate || this.reducedMotion()) {
            this.set(to);
            return;
        }
        this.cancelMove = animateCamera(this.win, this.get(), to, this.set, () => {
            this.cancelMove = null;
        });
    }
    cancel() {
        this.cancelMove?.();
        this.cancelMove = null;
    }
}
/** Whether the user asked for reduced motion. */
export function prefersReducedMotion(win) {
    return win?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? false;
}
//# sourceMappingURL=view-state.js.map