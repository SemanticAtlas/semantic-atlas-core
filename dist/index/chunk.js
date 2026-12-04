export const DEFAULT_EXCLUDED_KINDS = ['code', 'query'];
/** Removes Markdown inline syntax, keeping the words a reader sees. */
export function cleanMarkdown(markdown) {
    let t = markdown;
    t = t.replace(/<!--[\s\S]*?-->/g, ' ');
    t = t.replace(/%%[\s\S]*?%%/g, ' ');
    t = t.replace(/!\[\[[^\]]*\]\]/g, ' ');
    t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
    t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    t = t.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2');
    t = t.replace(/\[\[([^\]]*)\]\]/g, '$1');
    t = t.replace(/<\/?[a-zA-Z][^>]*>/g, ' ');
    t = t.replace(/\[\^[^\]]*\]/g, '');
    t = t.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/gm, '');
    const lines = t.split('\n').map((line) => {
        let l = line;
        l = l.replace(/^\s*(?:>\s*)+/, '');
        l = l.replace(/^\[![^\]]*\][+-]?\s*/, '');
        l = l.replace(/^#{1,6}\s+/, '');
        l = l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '');
        l = l.replace(/\*\*|__|~~|==|`/g, '');
        // Single * or _ around words (not inside snake_case words).
        l = l.replace(/(^|[^\w*])[*_](\S(?:[^*_]*\S)?)[*_](?=[^\w*]|$)/g, '$1$2');
        return l.replace(/\s+/g, ' ').trim();
    });
    return lines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
/** Replaces the link spans of `[start, end)` by their displayed text, then cleans the Markdown. */
function sectionText(note, start, end) {
    const spans = note.linkSpans.filter((s) => s.start >= start && s.end <= end).sort((a, b) => a.start - b.start);
    let out = '';
    let at = start;
    for (const s of spans) {
        if (s.start < at)
            continue;
        out += note.text.slice(at, s.start) + s.display;
        at = s.end;
    }
    out += note.text.slice(at, end);
    return cleanMarkdown(out);
}
function blocks(note, exclude, boundary) {
    const sections = note.sections.length > 0 ? [...note.sections].sort((a, b) => a.start - b.start) : [{ kind: 'paragraph', start: 0, end: note.text.length }];
    const stack = [];
    const out = [];
    let current = null;
    for (const s of sections) {
        if (s.kind === 'heading') {
            const level = s.level ?? 1;
            while (stack.length > 0 && stack[stack.length - 1].level >= level)
                stack.pop();
            stack.push({ level, text: cleanMarkdown(s.heading ?? note.text.slice(s.start, s.end)) });
            current = null;
            continue;
        }
        if (exclude.has(s.kind))
            continue;
        const text = sectionText(note, s.start, s.end);
        if (!text)
            continue;
        if (!current) {
            current = { headings: stack.map((h) => h.text), parts: [] };
            out.push(current);
        }
        current.parts.push({ text, start: s.start, end: s.end });
        if (boundary === 'section')
            current = null;
    }
    return out;
}
/** Sentences of a text (ending with . ! ? or the end of a paragraph). */
function sentences(text) {
    const out = [];
    for (const paragraph of text.split(/\n+/)) {
        const found = paragraph.match(/[^.!?]+[.!?]+["')\]»]*|[^.!?]+$/g) ?? [];
        for (const s of found) {
            const t = s.trim();
            if (t)
                out.push(t);
        }
    }
    return out;
}
export function chunkNote(note, options) {
    const { countTokens, maxTokens, overlapTokens, minTokens } = options;
    const exclude = new Set(options.excludeKinds ?? DEFAULT_EXCLUDED_KINDS);
    const all = blocks(note, exclude, options.boundary ?? 'heading');
    const total = all.reduce((n, b) => n + countTokens(b.parts.map((p) => p.text).join('\n')), 0);
    if (total < minTokens)
        return [];
    const chunks = [];
    for (const block of all) {
        const context = block.headings.join(' > ');
        const withContext = (body) => (context ? `${context}\n${body}` : body);
        const fits = (body) => countTokens(withContext(body)) <= maxTokens;
        // Range of the sections whose words are in `body`.
        let from = Infinity;
        let to = -Infinity;
        let last = { start: 0, end: 0 };
        const cover = (r) => {
            from = Math.min(from, r.start);
            to = Math.max(to, r.end);
            last = r;
        };
        const emit = (body) => {
            chunks.push({ text: withContext(body), headings: block.headings, start: from, end: to });
        };
        const tail = (body) => {
            if (overlapTokens <= 0)
                return '';
            const ws = body.split(' ');
            let k = ws.length;
            while (k > 0 && countTokens(ws.slice(k - 1).join(' ')) <= overlapTokens)
                k--;
            return ws.slice(k).join(' ');
        };
        let body = '';
        let fresh = true; // true while `body` holds only the overlap carried from the previous chunk
        const flush = () => {
            if (body && !fresh) {
                emit(body);
                body = tail(body);
                fresh = true;
                // The overlap comes from the last section reached.
                from = body ? last.start : Infinity;
                to = body ? last.end : -Infinity;
            }
        };
        for (const part of block.parts) {
            for (const sentence of sentences(part.text)) {
                const candidate = body ? `${body} ${sentence}` : sentence;
                if (fits(candidate)) {
                    body = candidate;
                    fresh = false;
                    cover(part);
                    continue;
                }
                flush();
                const afterOverlap = body ? `${body} ${sentence}` : sentence;
                if (fits(afterOverlap)) {
                    body = afterOverlap;
                    fresh = false;
                    cover(part);
                    continue;
                }
                // The sentence does not fit even after the overlap: cut it word by word.
                body = '';
                from = Infinity;
                to = -Infinity;
                for (const word of sentence.split(' ')) {
                    const next = body ? `${body} ${word}` : word;
                    if (fits(next)) {
                        body = next;
                        fresh = false;
                    }
                    else {
                        flush();
                        body = body ? `${body} ${word}` : word;
                        if (!fits(body))
                            body = word;
                        fresh = false;
                    }
                    cover(part);
                }
            }
        }
        if (body && !fresh)
            emit(body);
    }
    return chunks;
}
//# sourceMappingURL=chunk.js.map