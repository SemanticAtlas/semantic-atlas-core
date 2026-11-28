"""Print the REPORT.md tables from out/*/sizes.json, out/results.json and out/results-repeat.json.
Usage: python3 tables.py
"""
import json, pathlib, statistics

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "out"


def sizes():
    print("| build | opt | features | raw .wasm | gzip -9 | brotli -q 11 | base64(gzip) | JS glue (gzip) | cargo s | wasm-bindgen+wasm-opt s | sha256 (12) |")
    print("|---|---|---|--:|--:|--:|--:|--:|--:|--:|---|")
    for d in ["release", "release-s", "release-o3", "release-upstream", "repro-a", "repro-b"]:
        f = OUT / d / "sizes.json"
        if not f.exists():
            continue
        s = json.loads(f.read_text())
        opt = {"release": "z", "release-s": "s", "release-o3": "3"}.get(s["profile"], "?")
        print(f"| {d} | {opt} | {s['features'] or '-'} | {s['wasm']:,} | {s['wasmGzip9']:,} | {s['wasmBrotli11']:,} | {s['wasmBase64Gzip']:,} | "
              f"{s['glueJs']:,} ({s['glueJsGzip9']:,}) | {s['cargoSeconds']} | {s['postSeconds']} | {s['sha256'][:12]} |")


def mb(b):
    return f"{b / 1048576:.0f}"


def results(file):
    rs = json.loads((OUT / file).read_text())
    print("| build | model | weights | download | cos fp32 min / mean | cos q8-ref min | median ms (cpu) | p95 ms | 512-tok ms (cpu) | tok/s (cpu) | load ms | wasm mem MB | max RSS MB | loadavg |")
    print("|---|---|---|--:|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
    for r in rs:
        c = r["config"]
        if "error" in r:
            print(f"| {c['build']} | {c['model']} | {c['label']} | ERROR: {r['error'][:80]} |")
            continue
        p, s, m = r["parity"], r["speed"], r["memory"]
        print(f"| {c['build'].replace('out/', '')} | {c['model']} | {c['label']} | {mb(r['weightsBytes'])} MB | "
              f"{p['fp32']['min']:.6f} / {p['fp32']['mean']:.6f} | {p['q8']['min']:.4f} | "
              f"{s['medianMs']:.0f} ({s['cpu']['medianMs']:.0f}) | {s['p95Ms']:.0f} | {s['long']['ms']:.0f} ({s['long']['cpuMs']:.0f}) | "
              f"{s['tokensPerSec']:.0f} ({s['cpu']['tokensPerSec']:.0f}) | {s['loadMs']:.0f} | {mb(m['wasmFinalBytes'])} | {mb(m['maxRssBytes'])} | {s['loadAvg1m']['start']:.1f} |")


def repeat():
    f = OUT / "results-repeat.json"
    if not f.exists():
        return
    rs = [r for r in json.loads(f.read_text()) if "error" not in r]
    groups = {}
    for r in rs:
        c = r["config"]
        groups.setdefault((c["build"].replace("out/", ""), c["model"], c["label"]), []).append(r)
    print("| build | model | weights | n | best median ms | best 512-tok ms | best tok/s | median-of-runs tok/s | loadavg range |")
    print("|---|---|---|--:|--:|--:|--:|--:|---|")
    for k, g in sorted(groups.items(), key=lambda kv: (kv[0][1], kv[0][2], kv[0][0])):
        sp = [r["speed"] for r in g]
        la = [x["loadAvg1m"]["start"] for x in sp]
        print(f"| {k[0]} | {k[1]} | {k[2]} | {len(g)} | {min(x['medianMs'] for x in sp):.0f} | {min(x['long']['ms'] for x in sp):.0f} | "
              f"{max(x['tokensPerSec'] for x in sp):.0f} | {statistics.median(x['tokensPerSec'] for x in sp):.0f} | {min(la):.1f}-{max(la):.1f} |")


if __name__ == "__main__":
    print("## sizes\n"); sizes()
    print("\n## results.json\n"); results("results.json")
    print("\n## results-repeat.json\n"); repeat()
