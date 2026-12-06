/** Stable radial placement grouped by the first path segment, without simulation or randomness. */
export function relationsStaticLayout(ids, focus) {
    const xs = new Float32Array(ids.length), ys = new Float32Array(ids.length);
    const groups = new Map();
    ids.forEach((id, index) => {
        if (id === focus)
            return;
        const slash = id.indexOf('/');
        const folder = slash < 0 ? '' : id.slice(0, slash);
        const group = groups.get(folder) ?? [];
        group.push({ id, index });
        groups.set(folder, group);
    });
    const ordered = [...groups.keys()].sort();
    const total = ordered.reduce((sum, key) => sum + groups.get(key).length, 0);
    const radius = Math.max(50, Math.sqrt(total) * 24);
    let offset = 0;
    for (const key of ordered) {
        const group = groups.get(key);
        group.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.index - b.index);
        for (let i = 0; i < group.length; i++) {
            const angle = 2 * Math.PI * (offset + ((i * 0.618033988749895) % 1) * group.length) / total;
            const distance = radius * Math.sqrt((i + 1) / group.length);
            xs[group[i].index] = Math.cos(angle) * distance;
            ys[group[i].index] = Math.sin(angle) * distance;
        }
        offset += group.length;
    }
    return { xs, ys };
}
//# sourceMappingURL=static-layout.js.map