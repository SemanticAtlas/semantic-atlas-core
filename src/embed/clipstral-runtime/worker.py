#!/usr/bin/env python3
"""Pinned Clipstral inference over private stdin/stdout, without a network listener."""
import argparse
import base64
import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
from pathlib import Path

REVISION = "bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff"
FILES = {
    "config.json": "f8306d1cbdb96398bb60968cc9077f50b6b398c1a3d8c4812493248249b6fe65",
    "configuration_mistral_contrastive.py": "1e66800303b96941504458cb4704c9e658d7d9439795ae58810c538206d4b5b5",
    "image_processing_mistral_contrastive.py": "a0a3f9da6d57882ee85efdec879272e693d066b1a715d577bdfa0ada270e5098",
    "image_transforms.py": "b1c0e9097bd99bc61200b321c97d3154fb962a88f34d7a4f5a7028ef0230fd45",
    "modeling_mistral_contrastive.py": "bfffb4d59837780fb2ba188c673549ba1bffa16d583c9e9a8692fd2d233457fe",
    "model.safetensors": "e1ce98fbbe92b6110f5ce54a6e3dcc80d045f0b85409c63fae2358eb36e00641",
    "preprocessor_config.json": "045023a7b8ed56ffe6d284223e0fcaf8920076e4d4157f588fb154d8d6c24ab4",
    "processing_mistral_contrastive.py": "1cff7ac300e0499c9448411250bb31faf490aa928a900d37d9cc49a649f2f93e",
    "processor_config.json": "c82c4b5e15919f1aefed51ab8335e4644e115a6145e0679c63867ef996bdc912",
    "special_tokens_map.json": "519458cfd4f17687d907ac4b50d8e2fc7aef5dd3b8e92ff340988b96539264af",
    "tokenizer_config.json": "a55e663ce45dd79e88cf0360c67d6c37735851b3b77b9cb149ee22615e80a98a",
    "tokenizer.json": "4cf03ba7a9f5527b5fb6f948b14d683a17a12e152ff9c7195aef3964b2e98471",
}


def verify_model(model_dir):
    for name, expected in FILES.items():
        digest = hashlib.sha256()
        with (model_dir / name).open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise ValueError(f"{name}: SHA-256 mismatch")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--device", choices=("cpu", "mps", "cuda"), default="cpu")
    parser.add_argument("--image-size", type=int, choices=(224, 448), default=448)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--mps-fallback", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.threads <= 16:
        parser.error("--threads must be between 1 and 16")

    verify_model(args.model_dir)
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    if args.mps_fallback:
        os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    with tempfile.TemporaryDirectory(prefix="semantic-atlas-clipstral-modules-") as cache:
        os.environ["HF_MODULES_CACHE"] = cache
        with contextlib.redirect_stdout(sys.stderr):
            import torch
            from PIL import Image
            from transformers import AutoImageProcessor, AutoModel, AutoTokenizer

            torch.set_num_threads(args.threads)
            torch.set_num_interop_threads(1)
            if args.device == "mps" and not torch.backends.mps.is_available():
                raise RuntimeError("MPS is not available")
            if args.device == "cuda" and not torch.cuda.is_available():
                raise RuntimeError("CUDA is not available")
            model = AutoModel.from_pretrained(
                str(args.model_dir), trust_remote_code=True, local_files_only=True, dtype=torch.bfloat16
            ).eval().to(args.device)
            tokenizer = AutoTokenizer.from_pretrained(str(args.model_dir), local_files_only=True)
            processor = AutoImageProcessor.from_pretrained(
                str(args.model_dir), trust_remote_code=True, local_files_only=True,
                use_cv2_resize=False, size=args.image_size,
            )
        print(json.dumps({"type": "ready", "revision": REVISION, "dims": 1024, "device": args.device}), flush=True)
        for line in sys.stdin:
            request_id = None
            try:
                request = json.loads(line)
                request_id = request["id"]
                if not isinstance(request_id, int) or isinstance(request_id, bool):
                    raise ValueError("Invalid request id")
                with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
                    if request["type"] == "text":
                        text = request["text"]
                        limit = request["maxTokens"]
                        if not isinstance(text, str) or not isinstance(limit, int) or isinstance(limit, bool) or not 2 <= limit <= 512:
                            raise ValueError("Invalid text or token budget")
                        inputs = tokenizer(text, return_tensors="pt", truncation=True, max_length=limit)
                        vector = model.get_text_features(inputs["input_ids"].to(args.device), inputs["attention_mask"].to(args.device))[0]
                    elif request["type"] == "image":
                        image_bytes = base64.b64decode(request["data"], validate=True)
                        if not image_bytes or len(image_bytes) > 20 * 1024 * 1024:
                            raise ValueError("Image must be between 1 byte and 20 MiB")
                        with Image.open(io.BytesIO(image_bytes)) as image:
                            if image.width * image.height > 25_000_000:
                                raise ValueError("Image exceeds 25 megapixels")
                            pixels = processor(images=[image.convert("RGB")])["pixel_values"]
                        pixels = [pixel.to(device=args.device, dtype=torch.bfloat16) for pixel in pixels]
                        vector = model.get_image_features(pixels)[0]
                    else:
                        raise ValueError("Unsupported request type")
                    vector = vector.cpu().tolist()
                if len(vector) != 1024:
                    raise ValueError("Invalid embedding dimensions")
                print(json.dumps({"id": request_id, "vector": vector}, allow_nan=False), flush=True)
            except Exception as error:
                print(json.dumps({"id": request_id, "error": str(error)}), flush=True)


if __name__ == "__main__":
    main()
