# Clipstral experimental backend

The shared core can use Mistral Multimodal Embed 1B (Clipstral) through an explicitly supplied backend. `ClipstralEmbedder` implements the `SemanticIndex` embedder interface and returns image vectors in the same space. The pinned checkpoint, tokenizer and code are verified before use. The [desktop backend guide](../src/embed/clipstral-runtime/README.md) contains installation, example code, resource costs and limitations.

This is not an implementation of Clipstral in the existing WebAssembly engine. The optional Node/Electron transport starts a local Python worker over private standard input/output; it cannot start from a browser. Hosts must ask for permission to download the approximately 2.50 GB model and before sending private notes to any different transport. The PWO facade can accept a host-supplied embedder, but the Obsidian plugin and PWO application do not yet offer this backend as a setting; attachments are not automatically indexed.

The reference configuration uses PyTorch bfloat16, CPU or a supported GPU, and torchvision bicubic image preprocessing. The adapter limits text inputs to a conservative 512-token budget. Image input is limited to 20 MiB encoded and 25 megapixels decoded. The model's language coverage and retrieval quality need further evaluation.
