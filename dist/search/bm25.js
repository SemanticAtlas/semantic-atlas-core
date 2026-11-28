/**
 * Full-text search (BM25 via MiniSearch) for French and English notes: words from
 * `Intl.Segmenter`, lower case, accents folded, French and English stop words removed.
 * No stemming yet (planned: Snowball French and English).
 */
import MiniSearch from 'minisearch';
const STOP_WORDS = new Set(('a an and are as at be but by for from has have he her his i if in into is it its of on or our she so that the their them they this to was we were what when which who will with you your ' +
    'au aux avec ce ces cet cette d dans de des du elle elles en est et etait eu il ils je l la le les leur leurs lui m ma mais me meme mes moi mon n ne nos notre nous on ou par pas pour qu que qui s sa se ses son sont sur t ta te tes toi ton tu un une vos votre vous y').split(' '));
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const fold = (word) => word.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
/** Words of a text, folded, without stop words. */
export function tokenize(text) {
    const words = [];
    if (segmenter) {
        for (const s of segmenter.segment(text))
            if (s.isWordLike)
                words.push(s.segment);
    }
    else {
        words.push(...(text.match(/[\p{L}\p{N}]+/gu) ?? []));
    }
    const out = [];
    for (const w of words) {
        // "l'été" -> "été": drop elided articles kept by the segmenter.
        const word = fold(w).replace(/^[a-z]['’]/, '');
        if (word && !STOP_WORDS.has(word))
            out.push(word);
    }
    return out;
}
export class TextIndex {
    index = new MiniSearch({
        fields: ['title', 'text'],
        idField: 'id',
        tokenize,
        processTerm: (term) => term,
        searchOptions: { boost: { title: 3 }, prefix: (term) => term.length > 3, tokenize, processTerm: (term) => term },
    });
    set(id, title, text) {
        if (this.index.has(id))
            this.index.discard(id);
        this.index.add({ id, title, text });
    }
    delete(id) {
        if (this.index.has(id))
            this.index.discard(id);
    }
    get size() {
        return this.index.documentCount;
    }
    search(query, limit = 50) {
        return this.index
            .search(query)
            .slice(0, limit)
            .map((r) => ({ id: String(r.id), score: r.score }));
    }
}
//# sourceMappingURL=bm25.js.map