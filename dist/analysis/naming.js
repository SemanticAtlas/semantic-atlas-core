/**
 * Cluster names without a language model: class-based TF-IDF (c-TF-IDF, Grootendorst 2022) on
 * the titles, headings and tags of each cluster's notes. A term weighs more when it is frequent
 * in the cluster and rare in the others. Single words and two-word phrases from titles and
 * headings are scored; French and English stop words are ignored; accents are folded to compare
 * words but kept for display.
 */
import { STOP_WORDS } from '../search/bm25.js';
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const fold = (w) => w.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
/** Words of a text in order, with their folded key; stop words are kept as `null` to break phrases. */
function words(text) {
    const raw = [];
    if (segmenter) {
        for (const s of segmenter.segment(text))
            if (s.isWordLike)
                raw.push(s.segment);
    }
    else {
        raw.push(...(text.match(/[\p{L}\p{N}]+/gu) ?? []));
    }
    return raw.map((w) => {
        const surface = w.replace(/^[A-Za-z]['’]/, '');
        const key = fold(surface);
        if (key.length < 2 || STOP_WORDS.has(key) || /^\p{N}+$/u.test(key))
            return null;
        return { key, surface: surface.toLocaleLowerCase() };
    });
}
const PHRASE_BONUS = 1.2;
const UBIQUITOUS_DOCS = 0.25;
const UBIQUITOUS_CLUSTERS = 0.75;
export function keywordLabels(clusters, options) {
    const w = options.weights ?? { title: 3, heading: 1, tag: 2, text: 0.25 };
    const perCluster = new Map();
    const totals = new Map();
    const global = new Map();
    const surfaces = new Map();
    /** Notes and clusters in which each word appears, to recognise words found everywhere. */
    const docFreq = new Map();
    const clusterFreq = new Map();
    let docCount = 0;
    const seen = (key, surface) => {
        const m = surfaces.get(key) ?? new Map();
        m.set(surface, (m.get(surface) ?? 0) + 1);
        surfaces.set(key, m);
    };
    for (const c of clusters) {
        const counts = new Map();
        const add = (key, weight) => {
            counts.set(key, (counts.get(key) ?? 0) + weight);
            global.set(key, (global.get(key) ?? 0) + weight);
            totals.set(c.id, (totals.get(c.id) ?? 0) + weight);
        };
        const addText = (text, weight, phrases) => {
            const ws = words(text);
            ws.forEach((x, i) => {
                if (!x)
                    return;
                add(x.key, weight);
                seen(x.key, x.surface);
                const next = ws[i + 1];
                if (phrases && next) {
                    const key = `${x.key} ${next.key}`;
                    add(key, weight);
                    seen(key, `${x.surface} ${next.surface}`);
                }
            });
        };
        const inCluster = new Set();
        for (const d of c.docs) {
            docCount++;
            const inDoc = new Set();
            for (const text of [d.title, ...d.headings, ...d.tags.map((t) => t.replace(/[/_-]+/g, ' ')), d.text ?? '']) {
                for (const x of words(text))
                    if (x)
                        inDoc.add(x.key);
            }
            for (const key of inDoc) {
                docFreq.set(key, (docFreq.get(key) ?? 0) + 1);
                inCluster.add(key);
            }
            addText(d.title, w.title, true);
            for (const h of d.headings)
                addText(h, w.heading, true);
            for (const t of d.tags)
                addText(t.replace(/[/_-]+/g, ' '), w.tag, false);
            if (d.text && w.text > 0)
                addText(d.text, w.text, true);
        }
        for (const key of inCluster)
            clusterFreq.set(key, (clusterFreq.get(key) ?? 0) + 1);
        perCluster.set(c.id, counts);
    }
    // A word in a quarter of the notes and in three clusters out of four or more tells no
    // cluster apart (a title suffix, a template heading, a tag put everywhere): it is ignored,
    // with the phrases containing it. Needs at least three clusters to be meaningful.
    const nonEmpty = clusters.filter((c) => c.docs.length > 0).length;
    const ubiquitous = (word) => nonEmpty >= 3 && (docFreq.get(word) ?? 0) >= UBIQUITOUS_DOCS * docCount && (clusterFreq.get(word) ?? 0) >= UBIQUITOUS_CLUSTERS * nonEmpty;
    const average = clusters.length > 0 ? [...totals.values()].reduce((a, b) => a + b, 0) / clusters.length : 0;
    const display = (key) => {
        const m = surfaces.get(key);
        if (!m)
            return key;
        return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    };
    const out = new Map();
    for (const c of clusters) {
        const counts = perCluster.get(c.id) ?? new Map();
        const total = totals.get(c.id) ?? 0;
        const scored = [...counts.entries()]
            .map(([key, count]) => {
            const tf = count / total;
            const idf = Math.log(1 + average / (global.get(key) ?? 1));
            return { key, count, score: tf * idf * (key.includes(' ') ? PHRASE_BONUS : 1) };
        })
            .filter((t) => !t.key.split(' ').some(ubiquitous))
            // A phrase found only once is noise.
            .filter((t) => !t.key.includes(' ') || t.count >= 2 * Math.min(w.heading, w.title))
            .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));
        const chosen = [];
        // Same word in two languages or two forms ("mathématiques", "mathematical"): keep the best one.
        const sameRoot = (a, b) => {
            if (a.includes(' ') || b.includes(' ') || a.length < 6 || b.length < 6)
                return false;
            let k = 0;
            while (k < a.length && k < b.length && a[k] === b[k])
                k++;
            return k >= Math.min(7, Math.min(a.length, b.length) - 1);
        };
        for (const t of scored) {
            if (chosen.length >= options.terms)
                break;
            if (chosen.some((c2) => sameRoot(c2.key, t.key)))
                continue;
            // Skip a word that mostly appears inside a phrase already chosen, and the reverse.
            const covered = chosen.some((c2) => {
                const [big, small] = c2.key.length > t.key.length ? [c2, t] : [t, c2];
                return big.key.split(' ').includes(small.key) && small.count <= big.count * 1.25;
            });
            if (!covered)
                chosen.push(t);
        }
        const terms = chosen.map((t) => display(t.key));
        const first = terms.slice(0, 2).join(', ');
        out.set(c.id, { terms, name: first ? first.charAt(0).toLocaleUpperCase() + first.slice(1) : '' });
    }
    return out;
}
//# sourceMappingURL=naming.js.map