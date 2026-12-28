//! 离线核心库毫秒级 ECFP4 指纹相似度检索引擎（支持预构建 `carbene_ecfp4.bin` 内存缓存）

use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use chem_core::{
    compute_morgan_ecfp4, parse_smiles, perceive_rings_and_aromaticity, FingerprintIndex,
    MolTopology,
};
use serde::Serialize;
use tauri::AppHandle;

use crate::storage;

static FP_INDEX_CACHE: OnceLock<Mutex<Option<(PathBuf, FingerprintIndex)>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
pub struct SimilaritySearchHit {
    pub id: String,
    pub tanimoto: f64,
}

fn cache_slot() -> &'static Mutex<Option<(PathBuf, FingerprintIndex)>> {
    FP_INDEX_CACHE.get_or_init(|| Mutex::new(None))
}

fn resolve_fp_index_path(app: &AppHandle) -> Result<PathBuf, String> {
    // resolve_data_root 同时处理便携模式（<exe_dir>/data）与系统 app_data_dir 回退
    let (data_dir, _) = storage::resolve_data_root(app)?;
    Ok(data_dir.join("kb").join("carbene_ecfp4.bin"))
}

/// 在已预构建的 `carbene_ecfp4.bin` 离线指纹索引上执行毫秒级 Popcount 分桶 Top-K 相似度检索
pub fn run_kb_similarity_search(
    app: &AppHandle,
    query_smiles: &str,
    min_tanimoto: f64,
    top_k: usize,
) -> Result<Vec<SimilaritySearchHit>, String> {
    let graph = parse_smiles(query_smiles, "query")?;
    let topo = MolTopology::from_graph(&graph);
    let rings = perceive_rings_and_aromaticity(&graph, &topo);
    let q_fp = compute_morgan_ecfp4(&graph, &topo, &rings);

    let index_path = resolve_fp_index_path(app)?;
    if !index_path.exists() {
        return Err(format!(
            "未找到离线指纹索引 {}（请先放入或生成 carbene_ecfp4.bin）",
            index_path.display()
        ));
    }

    let mut guard = cache_slot()
        .lock()
        .map_err(|_| "指纹索引缓存锁异常".to_string())?;

    let needs_load = match guard.as_ref() {
        Some((cached_path, _)) => cached_path != &index_path,
        None => true,
    };
    if needs_load {
        let bytes = std::fs::read(&index_path)
            .map_err(|e| format!("读取指纹索引失败: {e}"))?;
        let idx = FingerprintIndex::from_binary(&bytes)?;
        *guard = Some((index_path, idx));
    }

    let (_, index) = guard
        .as_ref()
        .ok_or_else(|| "指纹索引缓存未初始化".to_string())?;
    let hits = index.search_top_k(&q_fp, min_tanimoto, top_k.clamp(1, 200));
    Ok(hits
        .into_iter()
        .map(|(id, tanimoto)| SimilaritySearchHit {
            id,
            tanimoto: (tanimoto * 10000.0).round() / 10000.0,
        })
        .collect())
}
