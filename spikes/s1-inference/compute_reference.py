"""Reference embeddings for spike S1, computed with ONNX Runtime (Python, CPU).

For each model of models.json: fp32 and q8 ONNX files, pinned revision, SHA-256 checked.
Outputs reference/<model>-<variant>.json: token counts, truncation flag, and the
L2-normalised embeddings. The WASM candidates are compared against these files.

Usage: python compute_reference.py [--cache DIR]
"""
import argparse, hashlib, json, os, pathlib, urllib.request
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

HERE = pathlib.Path(__file__).parent
MAX_TOKENS = 512


def fetch(cache: pathlib.Path, repo: str, rev: str, name: str, sha256: str | None) -> pathlib.Path:
    path = cache / repo.replace("/", "__") / rev / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        url = f"https://huggingface.co/{repo}/resolve/{rev}/{name}"
        tmp = path.with_suffix(path.suffix + ".part")
        urllib.request.urlretrieve(url, tmp)
        tmp.rename(path)
    if sha256:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        if h.hexdigest() != sha256:
            raise SystemExit(f"SHA-256 mismatch for {repo}/{name}")
    return path


def texts() -> list[dict]:
    data = json.loads((HERE / "sentences.json").read_text(encoding="utf-8"))
    items = data["texts"]
    base = " ".join(t["text"] for t in items if t["lang"] == "fr" and t["id"] != "long")
    for t in items:
        if t["text"] == "REPEAT":
            t["text"] = " ".join([base] * 8)
    return items + [dict(q, kind="query") for q in data["queries"]]


def embed(session, tok, model, items):
    out = []
    for it in items:
        prefix = model["prefix"]["query" if it.get("kind") == "query" else "passage"]
        enc = tok.encode(prefix + it["text"])
        ids = enc.ids
        truncated = len(ids) > MAX_TOKENS
        if truncated:
            ids = ids[: MAX_TOKENS - 1] + [ids[-1]]  # keep the final special token
        ids_arr = np.array([ids], dtype=np.int64)
        mask = np.ones_like(ids_arr)
        feeds = {"input_ids": ids_arr, "attention_mask": mask}
        if "token_type_ids" in [i.name for i in session.get_inputs()]:
            feeds["token_type_ids"] = np.zeros_like(ids_arr)
        hidden = session.run(None, feeds)[0][0]  # (tokens, dims)
        vec = hidden[0] if model["pooling"] == "cls" else hidden.mean(axis=0)
        vec = vec / np.linalg.norm(vec)
        out.append({"id": it["id"], "tokens": len(enc.ids), "truncated": truncated, "embedding": [round(float(x), 7) for x in vec]})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.expanduser("~/.cache/semantic-atlas-spikes/models"))
    args = ap.parse_args()
    cache = pathlib.Path(args.cache)
    models = json.loads((HERE / "models.json").read_text())
    items = texts()
    (HERE / "reference").mkdir(exist_ok=True)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    for key, model in models.items():
        src = model["sources"]["onnx"]
        f = src["files"]
        tok = Tokenizer.from_file(str(fetch(cache, src["repo"], src["revision"], "tokenizer.json", f["tokenizer.json"]["sha256"])))
        for variant, name in (("fp32", "onnx/model.onnx"), ("q8", "onnx/model_quantized.onnx")):
            path = fetch(cache, src["repo"], src["revision"], name, f[name]["sha256"])
            session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
            res = {"model": key, "variant": variant, "repo": src["repo"], "revision": src["revision"], "file": name,
                   "onnxruntime": ort.__version__, "maxTokens": MAX_TOKENS, "results": embed(session, tok, model, items)}
            (HERE / "reference" / f"{key}-{variant}.json").write_text(json.dumps(res))
            print(f"{key} {variant}: {len(res['results'])} embeddings")


if __name__ == "__main__":
    main()
