export const DEFAULT_THEME = {
    node: '#6b7280',
    accent: '#7c3aed',
    edge: '#9ca3af',
    text: '#111827',
    background: '#ffffff',
    font: '12px system-ui, sans-serif',
    semantic: '#0d9488',
};
export function readTheme(el) {
    const view = el.ownerDocument.defaultView;
    if (!view)
        return DEFAULT_THEME;
    const style = view.getComputedStyle(el);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    return {
        node: read('--sa-node', DEFAULT_THEME.node),
        accent: read('--sa-accent', DEFAULT_THEME.accent),
        edge: read('--sa-edge', DEFAULT_THEME.edge),
        text: read('--sa-text', DEFAULT_THEME.text),
        background: read('--sa-background', DEFAULT_THEME.background),
        font: read('--sa-font', DEFAULT_THEME.font),
        semantic: read('--sa-semantic', DEFAULT_THEME.semantic),
    };
}
//# sourceMappingURL=theme.js.map