/**
 * State of a view (camera, selection, filters) that a host can save and restore: the same shape
 * for `<sa-relations>`, `<sa-map>`, `<sa-explorer>` and `<sa-space>`.
 *
 * Cameras are in the coordinates of the data, not in pixels. A 2D camera keeps the size of the
 * view it was taken in, so that a restored camera shows the same area in a view of another size.
 */
import type { Camera } from './camera.js';
export type ViewKind = 'relations' | 'map' | 'explorer' | 'space';
/** 2D camera: world point at the centre, pixels per world unit, and the view size it was taken in. */
export interface Camera2DState {
    x: number;
    y: number;
    scale: number;
    width: number;
    height: number;
}
/** 3D orbit camera. */
export interface Camera3DState {
    target: [number, number, number];
    distance: number;
    yaw: number;
    pitch: number;
}
export interface ViewState {
    version: 1;
    kind: ViewKind;
    camera: Camera2DState | Camera3DState;
    /** Selected note. */
    selected: string | null;
    /** `<sa-relations>`: note the local graph is centred on, and its depth. */
    focus?: string | null;
    depth?: number;
    /** `<sa-explorer>`: highlighted path (drift). */
    path?: string[];
    /** `<sa-map>`: cluster shown alone (null for all). */
    group?: number | null;
}
export interface RestoreOptions {
    /** Moves the camera smoothly (default false; never with reduced motion). */
    animate?: boolean;
}
export interface CenterOptions {
    /** Moves the camera smoothly (default true; never with reduced motion). */
    animate?: boolean;
    /** Zoom relative to the view showing every note (1); by default the zoom is kept. */
    zoom?: number;
}
/** Thrown by `setViewState` for a state of another kind or version. */
export declare class ViewStateError extends Error {
    constructor(message: string);
}
/** Checks the shape of a state given to a view of `kind`; throws `ViewStateError` otherwise. */
export declare function checkViewState(state: unknown, kind: ViewKind, dims: 2 | 3): ViewState;
/** The camera of a 2D view as a state. */
export declare function cameraState(cam: Camera): Camera2DState;
/** The 2D camera of a state in a view of this size: the same area stays visible. */
export declare function cameraFromState(state: Camera2DState, width: number, height: number): Camera;
/** Calls `emit` once `delayMs` after the last call of the returned function (end of a gesture). */
export declare function debounced(win: Window | null, delayMs: number, emit: () => void): {
    schedule(): void;
    cancel(): void;
};
/** Delay of `sa-viewchange` after the last change. */
export declare const VIEW_CHANGE_DELAY_MS = 300;
/** Duration of an animated camera move. */
export declare const CAMERA_MOVE_MS = 350;
/** Moves a 2D camera smoothly to `to` (ease in-out), calling `apply` each frame; returns a cancel function. */
export declare function animateCamera(win: Window | null, from: Camera, to: Camera, apply: (cam: Camera) => void, done: () => void): () => void;
/** Moves a 2D camera at once or smoothly, cancelling a move still running. */
export declare class CameraMotion {
    private readonly win;
    private readonly reducedMotion;
    private readonly get;
    private readonly set;
    private cancelMove;
    constructor(win: Window | null, reducedMotion: () => boolean, get: () => Camera, set: (cam: Camera) => void);
    move(to: Camera, animate: boolean): void;
    cancel(): void;
}
/** Whether the user asked for reduced motion. */
export declare function prefersReducedMotion(win: Window | null): boolean;
//# sourceMappingURL=view-state.d.ts.map