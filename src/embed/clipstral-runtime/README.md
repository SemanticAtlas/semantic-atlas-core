# Experimental Clipstral backend

This backend connects the pinned [Mistral Multimodal Embed 1B](https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B) checkpoint to the shared `SemanticIndex`. It embeds text and images locally, in the same 1,024-dimensional space. It is not the existing WASM engine. Experimental Obsidian desktop integration uses `host.mjs`; PWO can accept a host-provided embedder but does not offer a built-in model choice. The browser cannot start this Python worker. It is not suitable for automatic download or indexing on mobile.

The worker receives text and image bytes over private stdin/stdout, not an HTTP service. It never downloads anything; the host decides what it sends. An application must obtain the user's consent before sending private notes to any different transport. The model weights and tokenizer alone are about 2.50 GB decimal; memory and inference cost are substantially higher than Granite Q8. Never download or run the model without asking the user.

## Setup

Use Python 3.11 in an isolated environment and install `requirements.txt` from this directory. The appropriate PyTorch installation varies by platform; in particular, Linux GPU wheels can be large. Download the [model files](https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/tree/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff) from revision `bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff` into one directory, including its Python source files. For example, after installing the requirements:

```sh
huggingface-cli download mistralai/Mistral-Multimodal-Embed-1B \
  --revision bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff --local-dir /path/to/clipstral
```

The worker checks the SHA-256 of every required source, configuration, tokenizer and weight file before loading the pinned custom code; altered or missing files are rejected. It uses an isolated temporary module cache and sets Hugging Face offline mode. Keep the model directory private and do not let untrusted processes modify it while the worker is running.

For Obsidian, install the core's JavaScript dependencies and build it, then configure the absolute path to this directory's `host.mjs`, alongside standalone Node, the Python executable and the model directory. The host expects `node host.mjs /path/to/python /path/to/model cpu` (or `mps`/`cuda`) and communicates using the core embedding-worker protocol over JSON lines on stdin/stdout. Only run a trusted core installation and Python environment: the host and model code execute with your account's permissions and receive note text.

## Use from Node or an Electron host

```js
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  CLIPSTRAL_MODEL, ClipstralEmbedder, clipstralTokenizer,
  DEFAULT_SEMANTIC_SETTINGS, chunkSettings, openIndexStore, SemanticIndex,
} from '@semanticatlas/core';
import { ClipstralProcess } from '@semanticatlas/core/clipstral-node';

const modelDir = '/path/to/clipstral';
const workerPath = fileURLToPath(new URL('./worker.py', import.meta.resolve('@semanticatlas/core/clipstral-node')));
const worker = new ClipstralProcess('/path/to/venv/bin/python', workerPath, [
  '--model-dir', modelDir, '--device', 'mps', '--mps-fallback',
]);
try {
  await worker.ready();
  const settings = { ...DEFAULT_SEMANTIC_SETTINGS };
  const embedder = new ClipstralEmbedder({
    transport: worker,
    countTokens: await clipstralTokenizer(await readFile(`${modelDir}/tokenizer.json`)),
    chunk: chunkSettings(settings),
    titleWeight: settings.titleWeight,
  });
  const index = await SemanticIndex.open({
    embedder, spec: CLIPSTRAL_MODEL, store: await openIndexStore('my-vault'),
    settings, centring: 'none',
  });
  // await index.update(noteInputs); await index.search('a question', 10);
  // const imageVector = await embedder.embedImage(imageBytes);
  index.close();
} finally {
  worker.close();
}
```

The host must use the same passage settings for `ClipstralEmbedder` and `SemanticIndex`, and keep the worker alive until indexing and queries finish. `openIndexStore` requires IndexedDB, which an Electron renderer or browser host provides. `embedImage` returns a vector; the core does **not** yet discover, store or search image attachments automatically.

`--device cpu` is the default; `--device mps` uses Apple GPU and `--device cuda` uses a compatible CUDA PyTorch installation. On the tested Mac M4, MPS needs `--mps-fallback` for a PyTorch assertion; other operations may also fall back to CPU. The default image preprocessing is 448 px with torchvision bicubic resizing, not the model card's OpenCV preprocessing; `--image-size 224` trades quality for lower resource use. Images are limited to 20 MiB encoded and 25 megapixels decoded. This integration limits text chunks and queries to 512 tokens, a conservative budget rather than a statement of the model's maximum.

The JavaScript tokenizer is SHA-256 checked against the pinned model. Oversized chunks are reported through `truncatedChunks`; queries and titles are also truncated to the configured token budget. The adapter rejects invalid dimensions, zero vectors and non-finite vectors. This model remains outside the built-in `MODELS` list so existing WASM clients cannot accidentally try to load its incompatible architecture.
