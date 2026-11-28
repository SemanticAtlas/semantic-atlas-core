//! Minimal encoder implementations (BERT / XLM-R family and ModernBERT) for single-sequence
//! inference (batch 1, no padding, so no attention mask beyond ModernBERT's sliding window).
//!
//! Every linear layer goes through `QMatMul`, so the same code runs with dense f32 weights
//! or with Q8_0 weights (GGUF, or quantized at load time). Numerics follow the Hugging Face
//! `transformers` reference code (BertModel, ModernBertModel).

use candle_core::quantized::{GgmlDType, QMatMul, QTensor};
use candle_core::{DType, Device, Module, Result, Tensor, D};
use candle_nn::LayerNorm;
use serde::Deserialize;
use std::collections::HashMap;

/// Weight source: dense tensors (from safetensors, any dtype, converted to f32) or GGUF.
pub enum Weights {
    Dense(HashMap<String, Tensor>),
    Quant(HashMap<String, QTensor>),
}

/// Which 2-D weights get Q8_0: every Linear weight and the word/token embedding table.
/// Small embeddings (position, token type) and all 1-D tensors stay in f32.
pub fn should_quantize(name: &str, shape: &[usize]) -> bool {
    shape.len() == 2
        && name.ends_with(".weight")
        && shape[1] % 32 == 0
        && !name.contains("position_embeddings")
        && !name.contains("token_type_embeddings")
}

pub struct Loader {
    w: Weights,
    /// Quantize dense weights to Q8_0 while loading.
    quantize_dense: bool,
    /// Dequantize Q8_0 linear weights to f32 (embedding tables stay Q8_0).
    f32_linear: bool,
}

impl Loader {
    pub fn new(w: Weights, quantize_dense: bool, f32_linear: bool) -> Self {
        Self { w, quantize_dense, f32_linear }
    }

    fn take(&mut self, name: &str) -> Result<Tensor> {
        match &mut self.w {
            Weights::Dense(m) => m
                .remove(name)
                .ok_or_else(|| candle_core::Error::Msg(format!("missing tensor {name}")))?
                .to_dtype(DType::F32),
            Weights::Quant(m) => m
                .remove(name)
                .ok_or_else(|| candle_core::Error::Msg(format!("missing tensor {name}")))?
                .dequantize(&Device::Cpu),
        }
    }

    fn has(&self, name: &str) -> bool {
        match &self.w {
            Weights::Dense(m) => m.contains_key(name),
            Weights::Quant(m) => m.contains_key(name),
        }
    }

    /// A matrix used by a matmul (`embedding == false`) or an embedding lookup.
    fn qmat(&mut self, name: &str, embedding: bool) -> Result<QMatMul> {
        let q = self.qmat_raw(name)?;
        match q {
            QMatMul::QTensor(t) if self.f32_linear && !embedding => Ok(QMatMul::Tensor(t.dequantize(&Device::Cpu)?)),
            q => Ok(q),
        }
    }

    fn qmat_raw(&mut self, name: &str) -> Result<QMatMul> {
        match &mut self.w {
            Weights::Dense(m) => {
                let t = m
                    .remove(name)
                    .ok_or_else(|| candle_core::Error::Msg(format!("missing tensor {name}")))?;
                if self.quantize_dense && should_quantize(name, t.dims()) {
                    let t = t.to_dtype(DType::F32)?;
                    QMatMul::from_qtensor(QTensor::quantize(&t, GgmlDType::Q8_0)?)
                } else {
                    Ok(QMatMul::Tensor(t.to_dtype(DType::F32)?))
                }
            }
            Weights::Quant(m) => {
                let q = m
                    .remove(name)
                    .ok_or_else(|| candle_core::Error::Msg(format!("missing tensor {name}")))?;
                QMatMul::from_qtensor(q)
            }
        }
    }

    fn linear(&mut self, prefix: &str, bias: bool) -> Result<Lin> {
        let w = self.qmat(&format!("{prefix}.weight"), false)?;
        let b = if bias { Some(self.take(&format!("{prefix}.bias"))?) } else { None };
        Ok(Lin { w, b })
    }

    fn layer_norm(&mut self, prefix: &str, bias: bool, eps: f64) -> Result<LayerNorm> {
        let w = self.take(&format!("{prefix}.weight"))?;
        if bias {
            let b = self.take(&format!("{prefix}.bias"))?;
            Ok(LayerNorm::new(w, b, eps))
        } else {
            // Zero bias: same numerics, but takes candle's fused layer_norm kernel.
            let b = w.zeros_like()?;
            Ok(LayerNorm::new(w, b, eps))
        }
    }
}

pub struct Lin {
    w: QMatMul,
    b: Option<Tensor>,
}

impl Module for Lin {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let ys = self.w.forward(xs)?;
        match &self.b {
            Some(b) => ys.broadcast_add(b),
            None => Ok(ys),
        }
    }
}

fn embed_lookup(table: &QMatMul, ids: &Tensor) -> Result<Tensor> {
    table.embedding(ids)
}

fn attention(q: &Tensor, k: &Tensor, v: &Tensor, head_dim: usize, mask: Option<&Tensor>) -> Result<Tensor> {
    // q, k, v: (1, heads, seq, head_dim), contiguous
    let scale = 1.0 / (head_dim as f64).sqrt();
    let att = (q.matmul(&k.t()?)? * scale)?;
    let att = match mask {
        Some(m) => att.broadcast_add(m)?,
        None => att,
    };
    let att = candle_nn::ops::softmax_last_dim(&att)?;
    att.matmul(v)
}

// ---------------------------------------------------------------- BERT (e5, XLM-R) ----

#[derive(Debug, Clone, Deserialize)]
pub struct BertConfig {
    pub vocab_size: usize,
    pub hidden_size: usize,
    pub num_hidden_layers: usize,
    pub num_attention_heads: usize,
    pub intermediate_size: usize,
    pub hidden_act: String,
    pub max_position_embeddings: usize,
    pub layer_norm_eps: f64,
    #[serde(default)]
    pub pad_token_id: usize,
    pub model_type: String,
}

struct BertLayer {
    q: Lin,
    k: Lin,
    v: Lin,
    o: Lin,
    ln1: LayerNorm,
    inter: Lin,
    out: Lin,
    ln2: LayerNorm,
}

pub struct Bert {
    cfg: BertConfig,
    word: QMatMul,
    pos: Tensor,
    tok_type0: Tensor,
    ln: LayerNorm,
    layers: Vec<BertLayer>,
    /// XLM-RoBERTa offsets positions by padding_idx + 1.
    pos_offset: usize,
}

impl Bert {
    pub fn load(mut l: Loader, cfg: BertConfig) -> Result<Self> {
        // Accept both "embeddings.*" and "bert.embeddings.*" / "roberta.embeddings.*".
        let root = ["", "bert.", "roberta."]
            .into_iter()
            .find(|p| l.has(&format!("{p}embeddings.word_embeddings.weight")))
            .ok_or_else(|| candle_core::Error::Msg("no BERT embeddings found".into()))?;
        let e = format!("{root}embeddings");
        let word = l.qmat(&format!("{e}.word_embeddings.weight"), true)?;
        let pos = l.take(&format!("{e}.position_embeddings.weight"))?;
        let tok_type0 = l.take(&format!("{e}.token_type_embeddings.weight"))?.get(0)?;
        let ln = l.layer_norm(&format!("{e}.LayerNorm"), true, cfg.layer_norm_eps)?;
        let mut layers = Vec::with_capacity(cfg.num_hidden_layers);
        for i in 0..cfg.num_hidden_layers {
            let p = format!("{root}encoder.layer.{i}");
            layers.push(BertLayer {
                q: l.linear(&format!("{p}.attention.self.query"), true)?,
                k: l.linear(&format!("{p}.attention.self.key"), true)?,
                v: l.linear(&format!("{p}.attention.self.value"), true)?,
                o: l.linear(&format!("{p}.attention.output.dense"), true)?,
                ln1: l.layer_norm(&format!("{p}.attention.output.LayerNorm"), true, cfg.layer_norm_eps)?,
                inter: l.linear(&format!("{p}.intermediate.dense"), true)?,
                out: l.linear(&format!("{p}.output.dense"), true)?,
                ln2: l.layer_norm(&format!("{p}.output.LayerNorm"), true, cfg.layer_norm_eps)?,
            });
        }
        let pos_offset = if cfg.model_type == "xlm-roberta" { cfg.pad_token_id + 1 } else { 0 };
        if !matches!(cfg.hidden_act.as_str(), "gelu" | "gelu_new" | "gelu_pytorch_tanh") {
            candle_core::bail!("unsupported hidden_act {}", cfg.hidden_act);
        }
        Ok(Self { cfg, word, pos, tok_type0, ln, layers, pos_offset })
    }

    pub fn max_tokens(&self) -> usize {
        self.cfg.max_position_embeddings - self.pos_offset
    }

    /// ids: (1, seq) u32 -> hidden states (1, seq, hidden)
    pub fn forward(&self, ids: &Tensor) -> Result<Tensor> {
        let seq = ids.dim(1)?;
        let h = self.cfg.num_attention_heads;
        let d = self.cfg.hidden_size / h;
        let x = embed_lookup(&self.word, ids)?;
        let pos = self.pos.narrow(0, self.pos_offset, seq)?;
        let x = x.broadcast_add(&pos)?.broadcast_add(&self.tok_type0)?;
        let mut x = self.ln.forward(&x)?;
        let exact_gelu = self.cfg.hidden_act == "gelu";
        for layer in &self.layers {
            let split = |t: Tensor| -> Result<Tensor> { t.reshape((1, seq, h, d))?.transpose(1, 2)?.contiguous() };
            let q = split(layer.q.forward(&x)?)?;
            let k = split(layer.k.forward(&x)?)?;
            let v = split(layer.v.forward(&x)?)?;
            let ctx = attention(&q, &k, &v, d, None)?;
            let ctx = ctx.transpose(1, 2)?.reshape((1, seq, h * d))?;
            let a = layer.ln1.forward(&(layer.o.forward(&ctx)? + &x)?)?;
            let i = layer.inter.forward(&a)?;
            let i = if exact_gelu { i.gelu_erf()? } else { i.gelu()? };
            x = layer.ln2.forward(&(layer.out.forward(&i)? + &a)?)?;
        }
        Ok(x)
    }
}

// --------------------------------------------------------------------- ModernBERT ----

#[derive(Debug, Clone, Deserialize)]
pub struct ModernBertConfig {
    pub vocab_size: usize,
    pub hidden_size: usize,
    pub num_hidden_layers: usize,
    pub num_attention_heads: usize,
    pub intermediate_size: usize,
    pub max_position_embeddings: usize,
    #[serde(default = "default_norm_eps")]
    pub norm_eps: f64,
    #[serde(default)]
    pub norm_bias: bool,
    #[serde(default)]
    pub attention_bias: bool,
    #[serde(default)]
    pub mlp_bias: bool,
    pub global_attn_every_n_layers: usize,
    pub global_rope_theta: f64,
    pub local_attention: usize,
    pub local_rope_theta: f64,
    #[serde(default = "default_act")]
    pub hidden_activation: String,
}
fn default_norm_eps() -> f64 {
    1e-5
}
fn default_act() -> String {
    "gelu".into()
}

struct Rope {
    cos: Tensor,
    sin: Tensor,
}

impl Rope {
    fn new(theta: f64, head_dim: usize, max_len: usize) -> Result<Self> {
        let inv: Vec<f32> = (0..head_dim)
            .step_by(2)
            .map(|i| (1.0 / theta.powf(i as f64 / head_dim as f64)) as f32)
            .collect();
        let half = inv.len();
        let mut freqs = Vec::with_capacity(max_len * half);
        for t in 0..max_len {
            for f in &inv {
                freqs.push(t as f32 * f);
            }
        }
        let freqs = Tensor::from_vec(freqs, (max_len, half), &Device::Cpu)?;
        Ok(Self { cos: freqs.cos()?, sin: freqs.sin()? })
    }
}

struct MbLayer {
    attn_norm: Option<LayerNorm>,
    wqkv: Lin,
    wo: Lin,
    mlp_norm: LayerNorm,
    wi: Lin,
    mlp_wo: Lin,
    local: bool,
}

pub struct ModernBert {
    cfg: ModernBertConfig,
    tok: QMatMul,
    emb_norm: LayerNorm,
    layers: Vec<MbLayer>,
    final_norm: LayerNorm,
    rope_global: Rope,
    rope_local: Rope,
    /// Rope tables are built for this many positions (grown lazily would need &mut).
    rope_len: usize,
}

impl ModernBert {
    pub fn load(mut l: Loader, cfg: ModernBertConfig, rope_len: usize) -> Result<Self> {
        let root = ["", "model."]
            .into_iter()
            .find(|p| l.has(&format!("{p}embeddings.tok_embeddings.weight")))
            .ok_or_else(|| candle_core::Error::Msg("no ModernBERT embeddings found".into()))?;
        let eps = cfg.norm_eps;
        let tok = l.qmat(&format!("{root}embeddings.tok_embeddings.weight"), true)?;
        let emb_norm = l.layer_norm(&format!("{root}embeddings.norm"), cfg.norm_bias, eps)?;
        let mut layers = Vec::with_capacity(cfg.num_hidden_layers);
        for i in 0..cfg.num_hidden_layers {
            let p = format!("{root}layers.{i}");
            let attn_norm = if l.has(&format!("{p}.attn_norm.weight")) {
                Some(l.layer_norm(&format!("{p}.attn_norm"), cfg.norm_bias, eps)?)
            } else {
                None // layer 0 uses Identity in transformers
            };
            layers.push(MbLayer {
                attn_norm,
                wqkv: l.linear(&format!("{p}.attn.Wqkv"), cfg.attention_bias)?,
                wo: l.linear(&format!("{p}.attn.Wo"), cfg.attention_bias)?,
                mlp_norm: l.layer_norm(&format!("{p}.mlp_norm"), cfg.norm_bias, eps)?,
                wi: l.linear(&format!("{p}.mlp.Wi"), cfg.mlp_bias)?,
                mlp_wo: l.linear(&format!("{p}.mlp.Wo"), cfg.mlp_bias)?,
                local: i % cfg.global_attn_every_n_layers != 0,
            });
        }
        let final_norm = l.layer_norm(&format!("{root}final_norm"), cfg.norm_bias, eps)?;
        let head_dim = cfg.hidden_size / cfg.num_attention_heads;
        let rope_len = rope_len.min(cfg.max_position_embeddings);
        let rope_global = Rope::new(cfg.global_rope_theta, head_dim, rope_len)?;
        let rope_local = Rope::new(cfg.local_rope_theta, head_dim, rope_len)?;
        if !matches!(cfg.hidden_activation.as_str(), "gelu" | "silu" | "gelu_pytorch_tanh") {
            candle_core::bail!("unsupported hidden_activation {}", cfg.hidden_activation);
        }
        Ok(Self { cfg, tok, emb_norm, layers, final_norm, rope_global, rope_local, rope_len })
    }

    pub fn max_tokens(&self) -> usize {
        self.rope_len
    }

    fn act(&self, x: &Tensor) -> Result<Tensor> {
        match self.cfg.hidden_activation.as_str() {
            "silu" => x.silu(),
            "gelu" => x.gelu_erf(),
            _ => x.gelu(),
        }
    }

    pub fn forward(&self, ids: &Tensor) -> Result<Tensor> {
        let seq = ids.dim(1)?;
        if seq > self.rope_len {
            candle_core::bail!("sequence of {seq} tokens exceeds {}", self.rope_len);
        }
        let h = self.cfg.num_attention_heads;
        let d = self.cfg.hidden_size / h;
        let half_window = self.cfg.local_attention / 2;
        // Sliding-window mask, only needed when the sequence is longer than the window.
        let local_mask = if seq > half_window + 1 {
            let m: Vec<f32> = (0..seq)
                .flat_map(|i| (0..seq).map(move |j| if i.abs_diff(j) > half_window { f32::NEG_INFINITY } else { 0.0 }))
                .collect();
            Some(Tensor::from_vec(m, (seq, seq), &Device::Cpu)?)
        } else {
            None
        };
        let cos_g = self.rope_global.cos.narrow(0, 0, seq)?;
        let sin_g = self.rope_global.sin.narrow(0, 0, seq)?;
        let cos_l = self.rope_local.cos.narrow(0, 0, seq)?;
        let sin_l = self.rope_local.sin.narrow(0, 0, seq)?;

        let x = embed_lookup(&self.tok, ids)?;
        let mut x = self.emb_norm.forward(&x)?;
        for layer in &self.layers {
            let hn = match &layer.attn_norm {
                Some(n) => n.forward(&x)?,
                None => x.clone(),
            };
            let qkv = layer.wqkv.forward(&hn)?.reshape((1, seq, 3, h, d))?.permute((2, 0, 3, 1, 4))?;
            let q = qkv.get(0)?.contiguous()?;
            let k = qkv.get(1)?.contiguous()?;
            let v = qkv.get(2)?.contiguous()?;
            let (cos, sin) = if layer.local { (&cos_l, &sin_l) } else { (&cos_g, &sin_g) };
            let q = candle_nn::rotary_emb::rope(&q, cos, sin)?;
            let k = candle_nn::rotary_emb::rope(&k, cos, sin)?;
            let mask = if layer.local { local_mask.as_ref() } else { None };
            let ctx = attention(&q, &k, &v, d, mask)?;
            let ctx = ctx.transpose(1, 2)?.reshape((1, seq, h * d))?;
            x = (layer.wo.forward(&ctx)? + &x)?;
            let m = layer.wi.forward(&layer.mlp_norm.forward(&x)?)?;
            let input = m.narrow(D::Minus1, 0, self.cfg.intermediate_size)?;
            let gate = m.narrow(D::Minus1, self.cfg.intermediate_size, self.cfg.intermediate_size)?;
            let m = (self.act(&input)? * gate)?;
            x = (layer.mlp_wo.forward(&m)? + &x)?;
        }
        self.final_norm.forward(&x)
    }
}
