"""Diagnostic: how stable are the q8 reference embeddings inside Python ONNX Runtime itself?

Re-embeds every text with the q8 model under several graph-optimisation levels and compares with
reference/<model>-q8.json (computed at ORT_ENABLE_ALL), and with the fp32 reference.

Usage: python -I diag_python_q8.py [model ...]   -> out/diag-python-<ortversion>.json
"""
import json, os, pathlib, sys

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # do not leave __pycache__ in ../ (not our directory)
sys.path.insert(0, str(HERE.parent))
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
from tokenizers import Tokenizer  # noqa: E402
from compute_reference import texts, embed  # noqa: E402

cache = pathlib.Path(os.path.expanduser("~/.cache/semantic-atlas-spikes/models"))
models = json.loads((HERE.parent / "models.json").read_text())
items = texts()
levels = {"disable": ort.GraphOptimizationLevel.ORT_DISABLE_ALL, "basic": ort.GraphOptimizationLevel.ORT_ENABLE_BASIC,
          "extended": ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED, "all": ort.GraphOptimizationLevel.ORT_ENABLE_ALL}
out = {"onnxruntime": ort.__version__, "results": {}}
for key in (sys.argv[1:] or list(models)):
    m = models[key]
    src = m["sources"]["onnx"]
    d = cache / src["repo"].replace("/", "__") / src["revision"]
    tok = Tokenizer.from_file(str(d / "tokenizer.json"))
    ref = {r["id"]: np.array(r["embedding"]) for r in json.loads((HERE.parent / "reference" / f"{key}-q8.json").read_text())["results"]}
    f32 = {r["id"]: np.array(r["embedding"]) for r in json.loads((HERE.parent / "reference" / f"{key}-fp32.json").read_text())["results"]}
    for name, lvl in levels.items():
        so = ort.SessionOptions()
        so.intra_op_num_threads = 1
        so.graph_optimization_level = lvl
        s = ort.InferenceSession(str(d / "onnx/model_quantized.onnx"), so, providers=["CPUExecutionProvider"])
        res = embed(s, tok, m, items)
        cq = [float(np.dot(ref[r["id"]], r["embedding"])) for r in res]
        cf = [float(np.dot(f32[r["id"]], r["embedding"])) for r in res]
        out["results"][f"{key}/{name}"] = {"cos_vs_q8ref_min": min(cq), "cos_vs_q8ref_mean": float(np.mean(cq)),
                                           "cos_vs_fp32_min": min(cf), "cos_vs_fp32_mean": float(np.mean(cf))}
        print(key, name, out["results"][f"{key}/{name}"], flush=True)
(HERE / "out").mkdir(exist_ok=True)
(HERE / "out" / f"diag-python-{ort.__version__}.json").write_text(json.dumps(out, indent=1))
