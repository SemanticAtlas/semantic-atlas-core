/**
 * Colours of the drawings, read from CSS custom properties so that the host application
 * (and its light or dark theme) decides: --sa-node, --sa-accent, --sa-edge, --sa-text,
 * --sa-background, --sa-font. Re-read them when the theme changes.
 */
export interface Theme {
    node: string;
    accent: string;
    edge: string;
    text: string;
    background: string;
    font: string;
}
export declare const DEFAULT_THEME: Theme;
export declare function readTheme(el: Element): Theme;
//# sourceMappingURL=theme.d.ts.map