//! Native tool: safetensors (f32/f16/bf16) -> GGUF with Q8_0 matrices (see models::should_quantize)
//! and f32 for everything else. Usage: convert <in.safetensors> <out.gguf>
#[cfg(not(target_arch = "wasm32"))]
fn main() -> candle_core::Result<()> {
    use candle_core::quantized::{gguf_file, GgmlDType, QTensor};
    use candle_core::{DType, Device};
    let args: Vec<String> = std::env::args().collect();
    let (src, dst) = (&args[1], &args[2]);
    let tensors = candle_core::safetensors::load(src, &Device::Cpu)?;
    let mut names: Vec<_> = tensors.keys().cloned().collect();
    names.sort();
    let mut out = Vec::new();
    for name in names {
        let t = &tensors[&name];
        if !t.dtype().is_float() {
            continue; // e.g. BERT position_ids (int64)
        }
        let t = t.to_dtype(DType::F32)?;
        let q = if sa_candle_embed::models::should_quantize(&name, t.dims()) { GgmlDType::Q8_0 } else { GgmlDType::F32 };
        out.push((name, QTensor::quantize(&t, q)?));
    }
    let refs: Vec<(&str, &QTensor)> = out.iter().map(|(n, q)| (n.as_str(), q)).collect();
    let arch = gguf_file::Value::String("sa-candle-embed".into());
    let mut f = std::io::BufWriter::new(std::fs::File::create(dst)?);
    gguf_file::write(&mut f, &[("general.architecture", &arch)], &refs)?;
    Ok(())
}
#[cfg(target_arch = "wasm32")]
fn main() {}
