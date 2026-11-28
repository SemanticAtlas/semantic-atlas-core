"""Download the `origin` sources of models.json (safetensors, config, tokenizer, pooling)
at their pinned revisions and verify SHA-256 where models.json gives one.

Same cache layout as ../compute_reference.py: <cache>/<repo with / -> __>/<revision>/<file>.
Prints the local path of each file. Usage: python -I fetch_models.py [--cache DIR]
"""
import argparse, hashlib, json, os, pathlib, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
SPIKE = HERE.parent


def sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.expanduser("~/.cache/semantic-atlas-spikes/models"))
    args = ap.parse_args()
    cache = pathlib.Path(args.cache)
    models = json.loads((SPIKE / "models.json").read_text())
    for key, model in models.items():
        src = model["sources"]["origin"]
        for name, meta in src["files"].items():
            path = cache / src["repo"].replace("/", "__") / src["revision"] / name
            if not path.exists():
                path.parent.mkdir(parents=True, exist_ok=True)
                url = f"https://huggingface.co/{src['repo']}/resolve/{src['revision']}/{name}"
                tmp = path.with_suffix(path.suffix + ".part")
                urllib.request.urlretrieve(url, tmp)
                tmp.rename(path)
            size = path.stat().st_size
            if meta.get("size") and size != meta["size"]:
                raise SystemExit(f"size mismatch for {src['repo']}/{name}: {size} != {meta['size']}")
            if meta.get("sha256"):
                got = sha256(path)
                if got != meta["sha256"]:
                    raise SystemExit(f"SHA-256 mismatch for {src['repo']}/{name}: {got}")
                status = "sha256 ok"
            else:
                status = "no pinned sha256"
            print(f"{key}\t{name}\t{size}\t{status}\t{path}")


if __name__ == "__main__":
    main()
