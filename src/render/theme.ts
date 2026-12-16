/**
 * Colours of the drawings, read from CSS custom properties so that the host application
 * (and its light or dark theme) decides: --sa-node, --sa-accent, --sa-edge, --sa-text,
 * --sa-background, --sa-font, and --sa-semantic for the links by meaning drawn over the
 * graph. Re-read them when the theme changes.
 */
export interface Theme {
	node: string;
	accent: string;
	edge: string;
	text: string;
	background: string;
	font: string;
	/** Colour of the semantic overlays of the link graph; the edge colour when absent. */
	semantic?: string;
}

export const DEFAULT_THEME: Theme = {
	node: '#6b7280',
	accent: '#7c3aed',
	edge: '#9ca3af',
	text: '#111827',
	background: '#ffffff',
	font: '12px system-ui, sans-serif',
	semantic: '#0d9488',
};

export function readTheme(el: Element): Theme {
	const view = el.ownerDocument.defaultView;
	if (!view) return DEFAULT_THEME;
	const style = view.getComputedStyle(el);
	const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
	return {
		node: read('--sa-node', DEFAULT_THEME.node),
		accent: read('--sa-accent', DEFAULT_THEME.accent),
		edge: read('--sa-edge', DEFAULT_THEME.edge),
		text: read('--sa-text', DEFAULT_THEME.text),
		background: read('--sa-background', DEFAULT_THEME.background),
		font: read('--sa-font', DEFAULT_THEME.font),
		semantic: read('--sa-semantic', DEFAULT_THEME.semantic!),
	};
}
