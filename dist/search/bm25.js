/**
 * Full-text search (BM25 via MiniSearch) for French and English notes: words from
 * `Intl.Segmenter`, lower case, accents folded, French and English stop words removed.
 * No stemming yet (planned: Snowball French and English).
 */
import MiniSearch from 'minisearch';
export const STOP_WORDS = new Set((
// English
'a about after all also although an and any are as at be because been before being between both but by can could did do does during each either etc for from had has have he her here his how however i if in into is it its just many may more most much must no not of often on one only or other our over same she should since so some such than that the their them then there these they this those through to too two under until upon used very was we well were what when where whether which while who whom why will with within without would you your ' +
    // French
    'a afin ainsi alors apres au aucun aussi autre autres aux avant avec avoir bien car ce ceci cela celle celles celui ces cet cette ceux chez comme comment d dans de depuis des deux donc dont du elle elles en encore entre est et etaient etait ete etre eu fait faire il ils je jusqu l la le les leur leurs lors lorsque lui m ma mais me meme mes moi moins mon n ne ni non nos notamment notre nous on ont ou par parce parmi pas peu peut peuvent plus plusieurs pour pourquoi puis qu quand que quel quelle quelles quels qui sa sans se selon ses si sien soit son sont sous suis sur t ta tandis te tel telle telles tels tes toi ton tous tout toute toutes tres tu un une unes uns vers via voici voila vos votre vous y').split(' '));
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