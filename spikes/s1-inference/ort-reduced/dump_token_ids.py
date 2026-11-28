"""Dump the Python `tokenizers` ids for every S1 text (same preprocessing as compute_reference.py),
so bench.mjs can check that @huggingface/tokenizers produces identical ids.

Usage: ../.venv/bin/python dump_token_ids.py  ->  out/token_ids.json
"""
import json, os, pathlib, sys

HERE = pathlib.Path(__file__).parent
sys.dont_write_bytecode = True  # do not leave __pycache__ in ../ (not our directory)
sys.path.insert(0, str(HERE.parent))
from compute_reference import texts  # noqa: E402  (same texts(), incl. the 'long' item)
import tokenizers  # noqa: E402
from tokenizers import Tokenizer  # noqa: E402

cache = pathlib.Path(os.path.expanduser("~/.cache/semantic-atlas-spikes/models"))
models = json.loads((HERE.parent / "models.json").read_text())
items = texts()
out = {"tokenizers": tokenizers.__version__, "models": {}}
for key, m in models.items():
    src = m["sources"]["onnx"]
    tok = Tokenizer.from_file(str(cache / src["repo"].replace("/", "__") / src["revision"] / "tokenizer.json"))
    rows = []
    for it in items:
        prefix = m["prefix"]["query" if it.get("kind") == "query" else "passage"]
        rows.append({"id": it["id"], "ids": tok.encode(prefix + it["text"]).ids})
    out["models"][key] = rows
(HERE / "out").mkdir(exist_ok=True)
(HERE / "out" / "token_ids.json").write_text(json.dumps(out))
print({k: len(v) for k, v in out["models"].items()}, "tokenizers", tokenizers.__version__)
