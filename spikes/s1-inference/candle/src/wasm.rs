//! wasm-bindgen surface: `new Embedder(weights, configJson, optionsJson)`, `embed(ids)`.
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Embedder(crate::Embedder);

fn js(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
impl Embedder {
    /// `weights` is copied once into linear memory (wasm-bindgen `Vec<u8>` argument).
    #[wasm_bindgen(constructor)]
    pub fn new(weights: Vec<u8>, config_json: &str, options_json: &str) -> Result<Embedder, JsError> {
        let opts: crate::Options = serde_json::from_str(options_json).map_err(js)?;
        Ok(Embedder(crate::Embedder::load(weights, config_json, &opts).map_err(js)?))
    }

    #[wasm_bindgen(js_name = maxTokens)]
    pub fn max_tokens(&self) -> usize {
        self.0.max_tokens()
    }

    pub fn embed(&self, ids: &[u32]) -> Result<Vec<f32>, JsError> {
        self.0.embed(ids).map_err(js)
    }
}

/// Current size of the WASM linear memory, in bytes.
#[wasm_bindgen(js_name = memoryBytes)]
pub fn memory_bytes() -> f64 {
    (core::arch::wasm32::memory_size(0) as f64) * 65536.0
}
