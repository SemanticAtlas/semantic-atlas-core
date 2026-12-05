/**
 * Two-finger pinch on a canvas: zoom around the middle of the fingers, and pan as the middle
 * moves. Shared by the 2D views (relations, map, explorer) and the 3D space. A single finger keeps
 * the view's own gestures (pan, select, drag a note); a second finger turns them into a pinch.
 */
import { type Camera } from './camera.js';
export interface Pinch {
    /** Middle of the two fingers, in CSS pixels of the canvas. */
    x: number;
    y: number;
    /** Distance between the fingers, in CSS pixels. */
    distance: number;
}
/** The 2D camera after the fingers went from `previous` to `next`. */
export declare function pinchCamera(camera: Camera, previous: Pinch, next: Pinch): Camera;
export interface PinchHandlers {
    /** A second finger touched: cancel the gesture the first one started. */
    start(): void;
    /** The fingers moved. */
    move(previous: Pinch, next: Pinch): void;
}
/**
 * Listens to touch pointers on `canvas` (capture phase). While two fingers are down, their events
 * do not reach the view's own handlers. Returns a function that removes the listeners.
 */
export declare function installPinch(canvas: HTMLElement, handlers: PinchHandlers): () => void;
//# sourceMappingURL=pinch.d.ts.map