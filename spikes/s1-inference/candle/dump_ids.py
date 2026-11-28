"""Dump token ids per model with the exact preprocessing of ../compute_reference.py
(texts(), prefixes, 512-token truncation keeping the final special token), using the
Python `tokenizers` package with both the `origin` and the `onnx` tokenizer.json.

Writes out/ids-<model>.json: [{id, kind, text, ids, tokens, truncated}]
(ids from the origin tokenizer) and reports whether origin and onnx ids agree.
Usage: python -I dump_ids.py [--cache DIR]
"""
import argparse, json, os, pathlib, sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import compute_reference as ref  # noqa: E402  (texts(), MAX_TOKENS)
import tokenizers  # noqa: E402
from tokenizers import Tokenizer  # noqa: E402


def encode(tok, model, items):
    out = []
    for it in items:
        prefix = model["prefix"]["query" if it.get("kind") == "query" else "passage"]
        text = prefix + it["text"]
        ids = tok.encode(text).ids
        n = len(ids)
        truncated = n > ref.MAX_TOKENS
        if truncated:
            ids = ids[: ref.MAX_TOKENS - 1] + [ids[-1]]
        out.append({"id": it["id"], "kind": it.get("kind", "passage"), "text": text, "ids": ids, "tokens": n, "truncated": truncated})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.expanduser("~/.cache/semantic-atlas-spikes/models"))
    args = ap.parse_args()
    cache = pathlib.Path(args.cache)
    models = json.loads((HERE.parent / "models.json").read_text())
    items = ref.texts()
    (HERE / "out").mkdir(exist_ok=True)
    for key, model in models.items():
        res = {}
        for src_name in ("origin", "onnx"):
            src = model["sources"][src_name]
            path = cache / src["repo"].replace("/", "__") / src["revision"] / "tokenizer.json"
            res[src_name] = encode(Tokenizer.from_file(str(path)), model, items)
        same = all(a["ids"] == b["ids"] for a, b in zip(res["origin"], res["onnx"]))
        (HERE / "out" / f"ids-{key}.json").write_text(json.dumps(res["origin"], ensure_ascii=False))
        lens = [r["tokens"] for r in res["origin"]]
        print(f"{key}: {len(lens)} items, tokens min {min(lens)} max {max(lens)}, "
              f"truncated {[r['id'] for r in res['origin'] if r['truncated']]}, origin==onnx ids: {same}, tokenizers {tokenizers.__version__}")


if __name__ == "__main__":
    main()
