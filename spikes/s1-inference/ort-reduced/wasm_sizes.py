"""Attribute the code size of a .wasm (linked with --profiling-funcs, i.e. with a 'name' section)
to C++ namespaces / components, to see what is left in a reduced build.

Usage: python wasm_sizes.py file.wasm [top_n]
"""
import re, sys
from collections import Counter


def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1
        r |= (x & 0x7F) << s; s += 7
        if x < 0x80:
            return r, i


def parse(path):
    b = open(path, "rb").read()
    i, sections, n_imports = 8, {}, 0
    while i < len(b):
        sid = b[i]; i += 1
        size, i = leb(b, i)
        start = i
        if sid == 0:
            nl, j = leb(b, i)
            name = b[j:j + nl].decode()
            sections.setdefault("custom:" + name, 0)
            sections["custom:" + name] += size
            if name == "name":
                names = parse_names(b, j + nl, start + size)
        elif sid == 2:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                for _ in range(2):
                    l, j = leb(b, j); j += l
                kind = b[j]; j += 1
                if kind == 0:
                    _, j = leb(b, j); n_imports += 1
                elif kind == 1:
                    j += 1; fl, j = leb(b, j); _, j = leb(b, j)
                    if fl & 1: _, j = leb(b, j)
                elif kind == 2:
                    fl, j = leb(b, j); _, j = leb(b, j)
                    if fl & 1: _, j = leb(b, j)
                elif kind == 3:
                    j += 2
                else:
                    j += 1
            sections["import"] = size
        elif sid == 10:
            cnt, j = leb(b, i)
            bodies = []
            for _ in range(cnt):
                bs, j2 = leb(b, j)
                bodies.append(bs + (j2 - j)); j = j2 + bs
            sections["code"] = size
        else:
            sections[{1: "type", 3: "function", 4: "table", 5: "memory", 6: "global", 7: "export", 9: "elem",
                      11: "data", 12: "datacount", 13: "tag"}.get(sid, str(sid))] = size
        i = start + size
    return sections, bodies, names, n_imports


def parse_names(b, i, end):
    names = {}
    while i < end:
        sub = b[i]; i += 1
        size, i = leb(b, i)
        if sub == 1:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                idx, j = leb(b, j); l, j = leb(b, j)
                names[idx] = b[j:j + l].decode("utf-8", "replace"); j += l
        i += size
    return names


RULES = [
    ("onnx schemas (onnx::*Schema/OpSchema, defs)", r"onnx::(GetOpSchema|OpSchema|.*Onnx_ver|.*_Onnx|.*FunctionBuilder|.*InferenceContext|.*shape_inference|.*Schema)"),
    ("onnx (other)", r"onnx::"),
    ("protobuf", r"google::protobuf|onnx::.*Proto|::ByteSizeLong|::_InternalSerialize|::_InternalParse"),
    ("abseil", r"absl::"),
    ("re2", r"re2::"),
    ("flatbuffers / ORT format", r"flatbuffers::|fbs::"),
    ("MLAS", r"Mlas|mlas"),
    ("contrib kernels", r"onnxruntime::contrib::"),
    ("graph optimizers", r"onnxruntime::(.*Fusion|.*Transformer|.*Elimination|.*Rewrite|optimizer|QDQ|.*Fuse|.*Optimizer|TransposeOptimizer|.*Selector|.*Action)"),
    ("CPU kernels / functors", r"onnxruntime::(.*Kernel|.*Op<|.*Compute|Elementwise|.*Broadcast|.*Functor|.*Reduce|.*Gather|.*Cast|.*Slice|.*Concat|.*Transpose|.*Softmax|.*MatMul|.*Quantize)"),
    ("ORT framework/session/graph", r"onnxruntime::"),
    ("libc++ / libc / emscripten", r"std::|__cxa|__cxx|^_?_?(malloc|free|memcpy|memset|printf|strto|dlmalloc|emscripten|__)"),
]


def main():
    path = sys.argv[1]
    top = int(sys.argv[2]) if len(sys.argv) > 2 else 25
    sections, bodies, names, n_imp = parse(path)
    total_code = sum(bodies)
    print("sections:", {k: v for k, v in sorted(sections.items(), key=lambda x: -x[1])})
    groups, per = Counter(), []
    for k, sz in enumerate(bodies):
        nm = names.get(k + n_imp, f"<{k}>")
        per.append((sz, nm))
        for g, rx in RULES:
            if re.search(rx, nm):
                groups[g] += sz; break
        else:
            groups["other / unnamed"] += sz
    print(f"\ncode section: {total_code} bytes, {len(bodies)} functions")
    for g, s in groups.most_common():
        print(f"  {s:9d}  {100 * s / total_code:5.1f}%  {g}")
    print(f"\ntop {top} functions:")
    for sz, nm in sorted(per, reverse=True)[:top]:
        print(f"  {sz:8d}  {nm[:150]}")


if __name__ == "__main__":
    main()
