// Demo of <sa-relations>: a small synthetic vault of linked notes in a few themes.
import { createAtlas, defineRelationsElement, type EdgeInput, type RelationsData, type RelationsElement } from '../../src/index';

const themes = ['Astronomy', 'Cooking', 'Jazz', 'Cryptography', 'Botany'];
const nodes: RelationsData['nodes'] = [];
const edges: EdgeInput[] = [];
let seed = 7;
const rand = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
themes.forEach((theme, t) => {
	const hub = `${theme}.md`;
	nodes.push({ id: hub, label: theme });
	for (let i = 1; i <= 10; i++) {
		const id = `${theme}/${theme} note ${i}.md`;
		nodes.push({ id, label: `${theme} ${i}` });
		edges.push({ from: id, to: hub, kind: 'link', count: 1 });
		if (i > 1 && rand() < 0.5) edges.push({ from: id, to: `${theme}/${theme} note ${i - 1}.md`, kind: rand() < 0.3 ? 'embed' : 'link', count: 1 });
		if (rand() < 0.08) {
			const other = themes[(t + 1) % themes.length]!;
			edges.push({ from: id, to: `${other}.md`, kind: 'property', count: 1 });
		}
	}
	edges.push({ from: hub, to: `${theme} reading list.md`, kind: 'unresolved', count: 1 });
});

const wasm = await (await fetch(new URL('engine.wasm', import.meta.url))).arrayBuffer();
const atlas = await createAtlas(wasm);
defineRelationsElement(customElements);
const graph = document.getElementById('graph') as RelationsElement;
graph.showUnresolved = true;
graph.atlas = atlas;
graph.data = { nodes, edges };
graph.addEventListener('sa-open', (e) => {
	const opened = document.getElementById('opened');
	if (opened) opened.textContent = `Open: ${(e as CustomEvent<{ id: string }>).detail.id}`;
});

const focus = document.getElementById('focus') as HTMLSelectElement;
const depth = document.getElementById('depth') as HTMLInputElement;
for (const n of nodes) focus.append(new Option(n.label, n.id));
const update = (): void => {
	graph.depth = Number(depth.value);
	graph.focusNote = focus.value || null;
};
focus.addEventListener('change', update);
depth.addEventListener('change', update);
