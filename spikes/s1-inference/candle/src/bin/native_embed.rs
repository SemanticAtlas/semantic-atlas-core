//! Native check of the same engine (no WASM): native_embed <weights> <config.json> <options-json> <ids.json>
//! ids.json: [{"id": "...", "ids": [..]}, ...]; prints [{"id", "embedding"}] JSON to stdout.
#[cfg(not(target_arch = "wasm32"))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let weights = std::fs::read(&a[1])?;
    let config = std::fs::read_to_string(&a[2])?;
    let opts: sa_candle_embed::Options = serde_json::from_str(&a[3])?;
    let items: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(&a[4])?)?;
    let t0 = std::time::Instant::now();
    let e = sa_candle_embed::Embedder::load(weights, &config, &opts)?;
    eprintln!("load {:?}", t0.elapsed());
    let mut out = Vec::new();
    let t0 = std::time::Instant::now();
    for it in &items {
        let ids: Vec<u32> = serde_json::from_value(it["ids"].clone())?;
        out.push(serde_json::json!({"id": it["id"], "embedding": e.embed(&ids)?}));
    }
    eprintln!("embed {} items {:?}", items.len(), t0.elapsed());
    println!("{}", serde_json::Value::Array(out));
    Ok(())
}
#[cfg(target_arch = "wasm32")]
fn main() {}
