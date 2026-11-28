"""Builds the spike S2 evaluation set from Wikipedia (English and French).

Topics come from the English "Vital articles, level 4" lists (Wikipedia:Vital articles/Level 4/<topic>), which give a clear ground truth.
For each topic, articles with both an English and a French version are drawn with a fixed seed:
some are kept in English only, some in French only, and some in both (translation pairs).
Texts are the article introductions (plain text), cut to about 250 words.

Wikipedia texts are under CC BY-SA 4.0: dataset.json records the source URL of every text.
Network is used only here, at development time; results are cached.

Usage: python build_dataset.py [--per-topic 50] [--seed 7]
"""
import argparse, hashlib, json, os, pathlib, random, re, time, urllib.parse, urllib.request

HERE = pathlib.Path(__file__).parent
CACHE = pathlib.Path(os.path.expanduser("~/.cache/semantic-atlas-spikes/wikipedia"))
UA = "SemanticAtlas-dataset-builder/0.1 (https://github.com/SemanticAtlas/semantic-atlas-core)"
TOPICS = [
    "Arts",
    "Biology and health sciences",
    "Everyday life",
    "History",
    "Mathematics",
    "Philosophy and religion",
    "Physical sciences",
    "Technology",
]


def api(lang: str, params: dict) -> dict:
    params = {**params, "format": "json", "formatversion": "2", "maxlag": "5"}
    query = urllib.parse.urlencode(sorted(params.items()))
    key = hashlib.sha256(f"{lang}?{query}".encode()).hexdigest()
    path = CACHE / lang / f"{key}.json"
    if path.exists():
        return json.loads(path.read_text())
    url = f"https://{lang}.wikipedia.org/w/api.php?{query}"
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            data = json.loads(urllib.request.urlopen(req, timeout=60).read())
            if "error" in data and data["error"].get("code") == "maxlag":
                time.sleep(5)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data))
            time.sleep(0.2)
            return data
        except Exception:
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"request failed: {url}")


def vital_titles(topic: str) -> list[str]:
    data = api("en", {"action": "parse", "page": f"Wikipedia:Vital articles/Level 4/{topic}", "prop": "links", "redirects": "1"})
    return sorted({l["title"] for l in data["parse"]["links"] if l["ns"] == 0 and l.get("exists")})


def words(text: str) -> list[str]:
    return text.split()


def clean(text: str, limit: int = 250) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    w = words(text)
    return " ".join(w[:limit])


def batch_info(lang: str, titles: list[str], langlink: str | None) -> dict:
    params = {"action": "query", "prop": "extracts", "exintro": "1", "explaintext": "1", "redirects": "1", "titles": "|".join(titles)}
    if langlink:
        params["prop"] = "extracts|langlinks"
        params["lllang"] = langlink
        params["lllimit"] = "max"
    data = api(lang, params)
    out = {}
    redirects = {r["from"]: r["to"] for r in data["query"].get("redirects", [])}
    normalized = {n["from"]: n["to"] for n in data["query"].get("normalized", [])}
    pages = {p["title"]: p for p in data["query"]["pages"]}
    for t in titles:
        final = redirects.get(normalized.get(t, t), normalized.get(t, t))
        p = pages.get(final)
        if not p or p.get("missing"):
            continue
        link = next((l["title"] for l in p.get("langlinks", []) if l["lang"] == langlink), None) if langlink else None
        out[t] = {"title": final, "extract": p.get("extract", ""), "link": link}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-topic", type=int, default=50)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rng = random.Random(args.seed)
    docs, articles = [], []
    for topic in TOPICS:
        titles = vital_titles(topic)
        rng.shuffle(titles)
        chosen = []
        for i in range(0, len(titles), 20):
            if len(chosen) >= args.per_topic:
                break
            en = batch_info("en", titles[i : i + 20], "fr")
            fr_titles = [v["link"] for v in en.values() if v["link"]]
            fr = batch_info("fr", fr_titles, None) if fr_titles else {}
            for t in titles[i : i + 20]:
                e = en.get(t)
                if not e or not e["link"] or e["link"] not in fr:
                    continue
                f = fr[e["link"]]
                if len(words(e["extract"])) < 60 or len(words(f["extract"])) < 40:
                    continue
                if any(a["en_title"] == e["title"] for a in chosen):
                    continue
                chosen.append({"topic": topic, "en_title": e["title"], "fr_title": f["title"], "en": clean(e["extract"]), "fr": clean(f["extract"])})
                if len(chosen) >= args.per_topic:
                    break
        if len(chosen) < args.per_topic:
            raise SystemExit(f"only {len(chosen)} articles for {topic}")
        # 20 % in both languages (pairs), 40 % English only, 40 % French only.
        n_pair = args.per_topic // 5
        n_en = (args.per_topic - n_pair) // 2
        for k, a in enumerate(chosen):
            mode = "pair" if k < n_pair else "en" if k < n_pair + n_en else "fr"
            a["mode"] = mode
            articles.append(a)
            for lang in (["en", "fr"] if mode == "pair" else [mode]):
                title = a[f"{lang}_title"]
                docs.append({
                    "id": f"{lang}:{title}",
                    "lang": lang,
                    "topic": topic,
                    "title": title,
                    "article": a["en_title"],
                    "text": a[lang],
                    "source": f"https://{lang}.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
                })
        print(f"{topic}: {len(chosen)} articles")
    queries = []
    for a in articles:
        ids = {lang: f"{lang}:{a[f'{lang}_title']}" for lang in ("en", "fr")}
        present = [lang for lang in ("en", "fr") if a["mode"] in (lang, "pair")]
        relevant = [ids[l] for l in present]
        for qlang in ("en", "fr"):
            kind = "same-language" if qlang in present and a["mode"] != "pair" else "cross-language" if a["mode"] != "pair" else "pair"
            if a["mode"] == "pair" and qlang == "fr":
                continue  # one title query per pair is enough
            queries.append({"id": f"q-{qlang}:{a[f'{qlang}_title']}", "lang": qlang, "kind": kind, "text": a[f"{qlang}_title"], "topic": a["topic"], "relevant": relevant})
    out = {
        "license": "Texts from Wikipedia (English and French), CC BY-SA 4.0; see each document's source URL.",
        "built_with": {"seed": args.seed, "per_topic": args.per_topic, "topics": TOPICS, "vital_articles": "Wikipedia:Vital articles/Level 4/<topic> (English Wikipedia)"},
        "docs": docs,
        "queries": queries,
    }
    (HERE / "dataset.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"{len(docs)} documents, {len(queries)} queries")


if __name__ == "__main__":
    main()
