"""Reference link graph for the spike S2 documents: the real Wikipedia links between the articles
of the set, in each language (links through redirects included). Used to evaluate suggested links
by masking some of them (spec section 8.3).

Network is used only here, at development time; responses are cached (same cache as S2).
Wikipedia data is under CC BY-SA 4.0; links.json records where it comes from.

Usage: python fetch_links.py
"""
import json, pathlib, sys

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "s2-quality"))
from build_dataset import api  # noqa: E402  (cached, polite client with a generic User-Agent)


def chunks(xs, n):
    for i in range(0, len(xs), n):
        yield xs[i : i + n]


def all_pages(lang, params, prop):
    """Every page of a query, following continuation; returns {title: [items of prop]}."""
    out, cont = {}, {}
    while True:
        data = api(lang, {**params, **cont})
        for p in data.get("query", {}).get("pages", []):
            out.setdefault(p["title"], []).extend(p.get(prop, []))
        if "continue" not in data:
            return out
        cont = {k: v for k, v in data["continue"].items()}


def main():
    data = json.loads((HERE.parent / "s2-quality" / "dataset.json").read_text())
    edges = set()
    for lang in ("en", "fr"):
        docs = [d for d in data["docs"] if d["lang"] == lang]
        by_title = {d["title"]: d["id"] for d in docs}
        # Titles that lead to each article: itself and its redirects.
        target = dict(by_title)
        for batch in chunks(list(by_title), 50):
            pages = all_pages(lang, {"action": "query", "prop": "redirects", "titles": "|".join(batch), "rdlimit": "max", "rdnamespace": "0"}, "redirects")
            for title, rds in pages.items():
                if title in by_title:
                    for r in rds:
                        target[r["title"]] = by_title[title]
        for batch in chunks(list(by_title), 50):
            pages = all_pages(lang, {"action": "query", "prop": "links", "titles": "|".join(batch), "pllimit": "max", "plnamespace": "0"}, "links")
            for title, links in pages.items():
                src = by_title.get(title)
                if src is None:
                    continue
                for l in links:
                    dst = target.get(l["title"])
                    if dst and dst != src:
                        edges.add((src, dst))
        print(lang, len(docs), "articles,", sum(1 for e in edges if e[0].startswith(lang + ":")), "links", flush=True)
    out = {
        "license": "CC BY-SA 4.0 (links between Wikipedia articles)",
        "built_with": "fetch_links.py: prop=links of each article, links through redirects resolved, both languages",
        "links": sorted([a, b] for a, b in edges),
    }
    (HERE / "links.json").write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n")
    print(len(edges), "links written")


if __name__ == "__main__":
    main()
