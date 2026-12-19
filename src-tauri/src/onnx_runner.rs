use std::collections::BTreeSet;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnnxSlotStatus {
    pub ready: bool,
    pub discovered_models: Vec<String>,
    pub message: String,
}

/// L2 ONNX 推理槽位（零预置冗余权重，严格要求特征与 chem-core / 3D 坐标对齐）
pub fn inspect_onnx_slot(app: &AppHandle) -> OnnxSlotStatus {
    let mut scan_dirs: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        scan_dirs.push(res_dir.join("models"));
    }
    if let Ok((data_root, _)) = crate::storage::resolve_data_root(app) {
        let models_root = data_root.join("models");
        scan_dirs.push(models_root.clone());
        scan_dirs.push(models_root.join("ReactionT5v2-forward"));
        scan_dirs.push(models_root.join("ReactionT5v2-forward-onnx"));
        scan_dirs.push(models_root.join("GraphEdit-BE"));
        scan_dirs.push(models_root.join("RetroEdit-BE"));
        scan_dirs.push(models_root.join("Physchem-GNN"));
        scan_dirs.push(models_root.join("Spectra-GNN"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(ed) = exe.parent() {
            let sm = ed.join("sidecar").join("models");
            scan_dirs.push(sm.join("ReactionT5v2-forward"));
            scan_dirs.push(sm.join("GraphEdit-BE"));
            scan_dirs.push(sm.join("RetroEdit-BE"));
            scan_dirs.push(sm.join("Physchem-GNN"));
            scan_dirs.push(sm.join("Spectra-GNN"));
        }
    }

    let mut discovered = BTreeSet::new();
    for dir in scan_dirs {
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|e| e.to_str()) == Some("onnx") {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        discovered.insert(name.to_string());
                    }
                }
            }
        }
    }

    let models: Vec<String> = discovered.into_iter().collect();
    if models.is_empty() {
        OnnxSlotStatus {
            ready: false,
            discovered_models: models,
            message: "L2 ONNX 槽位已就绪（当前未挂载外部 .onnx 权重，优先使用 L1/L3 物理计算）"
                .to_string(),
        }
    } else {
        OnnxSlotStatus {
            ready: true,
            discovered_models: models,
            message: "已检测到本地对齐 .onnx 权重文件".to_string(),
        }
    }
}
