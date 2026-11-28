//! Spike S1 / Candle: sentence embeddings (BERT family and ModernBERT) for WebAssembly.
//!
//! `Embedder::load(weights, config_json, options)` then `embed(token_ids)` returns the pooled,
//! L2-normalised vector. Tokenization happens outside (JS `@huggingface/tokenizers`).

pub mod models;
#[cfg(target_arch = "wasm32")]
mod wasm;

use candle_core::quantized::gguf_file;
use candle_core::{DType, Device, Result, Tensor, D};
use models::{Bert, BertConfig, Loader, ModernBert, ModernBertConfig, Weights};
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Pooling {
    Cls,
    Mean,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    #[default]
    Safetensors,
    Gguf,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    /// This crate's encoder code (models.rs), f32 or Q8_0.
    #[default]
    Own,
    /// Stock candle-transformers models (needs the `upstream` cargo feature; f32 only).
    Upstream,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Options {
    pub pooling: Pooling,
    #[serde(default)]
    pub format: Format,
    #[serde(default)]
    pub engine: Engine,
    /// Quantize dense (safetensors) weights to Q8_0 while loading.
    #[serde(default)]
    pub quantize: bool,
    /// Run linear layers in f32 (dequantize Q8_0 matrices at load); embedding tables stay Q8_0.
    #[serde(default)]
    pub f32_linear: bool,
    /// Maximum sequence length to prepare for (rope tables). Default 512.
    #[serde(default = "default_max_tokens")]
    pub max_tokens: usize,
}
fn default_max_tokens() -> usize {
    512
}

enum Model {
    Bert(Bert),
    ModernBert(ModernBert),
    #[cfg(feature = "upstream")]
    UpBert(candle_transformers::models::bert::BertModel),
    #[cfg(feature = "upstream")]
    UpModernBert(candle_transformers::models::modernbert::ModernBert),
}

pub struct Embedder {
    model: Model,
    pooling: Pooling,
    max_tokens: usize,
}

#[derive(Deserialize)]
struct ModelType {
    model_type: String,
}

fn read_weights(data: Vec<u8>, format: Format) -> Result<Weights> {
    match format {
        Format::Safetensors => {
            let map = candle_core::safetensors::load_buffer(&data, &Device::Cpu)?;
            drop(data);
            Ok(Weights::Dense(map))
        }
        Format::Gguf => {
            let mut cur = std::io::Cursor::new(&data[..]);
            let content = gguf_file::Content::read(&mut cur)?;
            let mut map = HashMap::new();
            for name in content.tensor_infos.keys() {
                map.insert(name.clone(), content.tensor(&mut cur, name, &Device::Cpu)?);
            }
            drop(data);
            Ok(Weights::Quant(map))
        }
    }
}

fn json<T: for<'de> Deserialize<'de>>(s: &str) -> Result<T> {
    serde_json::from_str(s).map_err(|e| candle_core::Error::Msg(format!("config: {e}")))
}

impl Embedder {
    pub fn load(weights: Vec<u8>, config_json: &str, opts: &Options) -> Result<Self> {
        let mt: ModelType = json(config_json)?;
        let model = match opts.engine {
            Engine::Own => {
                let loader = Loader::new(read_weights(weights, opts.format)?, opts.quantize, opts.f32_linear);
                match mt.model_type.as_str() {
                    "bert" | "xlm-roberta" => Model::Bert(Bert::load(loader, json::<BertConfig>(config_json)?)?),
                    "modernbert" => Model::ModernBert(ModernBert::load(
                        loader,
                        json::<ModernBertConfig>(config_json)?,
                        opts.max_tokens,
                    )?),
                    other => candle_core::bail!("unsupported model_type {other}"),
                }
            }
            #[cfg(feature = "upstream")]
            Engine::Upstream => {
                use candle_transformers::models::{bert, modernbert};
                if opts.format != Format::Safetensors || opts.quantize {
                    candle_core::bail!("upstream engine: f32 safetensors only");
                }
                let vb = candle_nn::VarBuilder::from_buffered_safetensors(weights, DType::F32, &Device::Cpu)?;
                match mt.model_type.as_str() {
                    "bert" => Model::UpBert(bert::BertModel::load(vb, &json::<bert::Config>(config_json)?)?),
                    "modernbert" => {
                        // candle expects ModernBertForMaskedLM names ("model." prefix); the
                        // sentence-transformers checkpoint is a bare ModernBertModel.
                        let vb = vb.rename_f(|n: &str| n.strip_prefix("model.").unwrap_or(n).to_string());
                        Model::UpModernBert(modernbert::ModernBert::load(vb, &json::<modernbert::Config>(config_json)?)?)
                    }
                    other => candle_core::bail!("upstream engine: unsupported model_type {other}"),
                }
            }
            #[cfg(not(feature = "upstream"))]
            Engine::Upstream => candle_core::bail!("built without the `upstream` feature"),
        };
        let max_tokens = match &model {
            Model::Bert(m) => m.max_tokens().min(opts.max_tokens),
            Model::ModernBert(m) => m.max_tokens(),
            #[cfg(feature = "upstream")]
            _ => opts.max_tokens,
        };
        Ok(Self { model, pooling: opts.pooling, max_tokens })
    }

    pub fn max_tokens(&self) -> usize {
        self.max_tokens
    }

    /// Token ids of one sequence (already truncated, special tokens included) ->
    /// pooled, L2-normalised embedding.
    pub fn embed(&self, ids: &[u32]) -> Result<Vec<f32>> {
        if ids.is_empty() || ids.len() > self.max_tokens {
            candle_core::bail!("expected 1..={} tokens, got {}", self.max_tokens, ids.len());
        }
        let ids = Tensor::new(ids, &Device::Cpu)?.unsqueeze(0)?;
        let hidden = match &self.model {
            Model::Bert(m) => m.forward(&ids)?,
            Model::ModernBert(m) => m.forward(&ids)?,
            #[cfg(feature = "upstream")]
            Model::UpBert(m) => m.forward(&ids, &ids.zeros_like()?, None)?,
            #[cfg(feature = "upstream")]
            Model::UpModernBert(m) => m.forward(&ids, &ids.ones_like()?)?,
        };
        let hidden = hidden.squeeze(0)?.to_dtype(DType::F32)?; // (seq, dims)
        let v = match self.pooling {
            Pooling::Cls => hidden.get(0)?,
            Pooling::Mean => hidden.mean(0)?,
        };
        let norm = v.sqr()?.sum_keepdim(D::Minus1)?.sqrt()?;
        v.broadcast_div(&norm)?.to_vec1::<f32>()
    }
}
