use crate::storage::resolve_data_root;
use chem_core::{element_by_num, export_xyz, to_canonical_smiles, ChemGraph, ComputeSource};
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncBufReadExt;
use tokio::process::Command;
use tokio::sync::oneshot;

const XTB_CACHE_MAX_ENTRIES: usize = 256;
const XTB_CACHE_SCHEMA: &str = "xtb-cache-v2";
const XTB_PATH_CACHE_MAX_ENTRIES: usize = 128;
const XTB_PATH_TIMEOUT_SECS: u64 = 60;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct XtbRunOptions {
    pub thread_mode: Option<String>,
    pub threads: Option<usize>,
    pub max_concurrency: Option<usize>,
    pub timeout_secs: Option<u64>,
    pub method: Option<String>,
    pub active_concurrency: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputeCacheStats {
    pub total_bytes: u64,
    pub opt_entries: usize,
    pub path_entries: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputeHardwareInfo {
    pub logical_cores: usize,
    pub physical_cores: usize,
    pub dml_supported: bool,
    pub hardware_accel_enabled: bool,
    pub active_onnx_device: String,
}

pub fn resolve_xtb_threads(atom_count: usize, opts: Option<&XtbRunOptions>) -> usize {
    let logical = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let physical = (logical / 2).max(2);
    let mode = opts
        .and_then(|o| o.thread_mode.as_deref())
        .unwrap_or("smart");
    if mode == "manual" {
        return opts
            .and_then(|o| o.threads)
            .unwrap_or(physical.min(4))
            .clamp(1, logical);
    }
    let concurrency = opts
        .and_then(|o| o.active_concurrency)
        .unwrap_or(1)
        .max(1);
    if concurrency > 1 {
        let budget = (physical.saturating_sub(1)).max(2);
        return (budget / concurrency).clamp(1, 4);
    }
    if atom_count <= 24 {
        2.min(physical)
    } else if atom_count <= 48 {
        4.min(physical)
    } else {
        physical.clamp(2, 6)
    }
}

fn xtb_opt_disk_cache_file(app: &AppHandle, key: &str) -> Option<PathBuf> {
    let (root, _) = resolve_data_root(app).ok()?;
    let dir = root.join("cache").join("xtb_opt");
    Some(dir.join(format!("{:016x}.json", hash_str_u64(key))))
}

fn read_xtb_opt_disk_cache(app: &AppHandle, key: &str) -> Option<XtbResult> {
    let p = xtb_opt_disk_cache_file(app, key)?;
    let raw = std::fs::read_to_string(p).ok()?;
    serde_json::from_str::<XtbResult>(&raw).ok()
}

fn write_xtb_opt_disk_cache(app: &AppHandle, key: &str, result: &XtbResult) {
    let Some(path) = xtb_opt_disk_cache_file(app, key) else {
        return;
    };
    let Some(dir) = path.parent() else {
        return;
    };
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    if let Ok(mut entries) = std::fs::read_dir(dir).map(|rd| rd.flatten().collect::<Vec<_>>()) {
        if entries.len() >= 256 {
            entries.sort_by_key(|e| {
                e.metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(SystemTime::UNIX_EPOCH)
            });
            for old in entries.iter().take(entries.len() - 255) {
                let _ = std::fs::remove_file(old.path());
            }
        }
    }
    if let Ok(json) = serde_json::to_string(result) {
        let _ = std::fs::write(path, json);
    }
}

pub fn get_compute_cache_stats(app: &AppHandle) -> ComputeCacheStats {
    let mut total_bytes = 0u64;
    let mut opt_entries = 0usize;
    let mut path_entries = 0usize;
    if let Ok((root, _)) = resolve_data_root(app) {
        let opt_dir = root.join("cache").join("xtb_opt");
        if let Ok(rd) = std::fs::read_dir(opt_dir) {
            for e in rd.flatten() {
                if let Ok(meta) = e.metadata() {
                    if meta.is_file() {
                        total_bytes = total_bytes.saturating_add(meta.len());
                        opt_entries += 1;
                    }
                }
            }
        }
        let path_dir = root.join("cache").join("xtb_path");
        if let Ok(rd) = std::fs::read_dir(path_dir) {
            for e in rd.flatten() {
                if let Ok(meta) = e.metadata() {
                    if meta.is_file() {
                        total_bytes = total_bytes.saturating_add(meta.len());
                        path_entries += 1;
                    }
                }
            }
        }
    }
    ComputeCacheStats {
        total_bytes,
        opt_entries,
        path_entries,
    }
}

pub fn clear_compute_cache(app: &AppHandle) -> Result<ComputeCacheStats, String> {
    if let Ok(mut g) = xtb_calc_cache().lock() {
        g.clear();
    }
    if let Ok(mut g) = xtb_path_cache().lock() {
        g.clear();
    }
    if let Ok((root, _)) = resolve_data_root(app) {
        for sub in ["xtb_opt", "xtb_path"] {
            let dir = root.join("cache").join(sub);
            if dir.exists() {
                let _ = std::fs::remove_dir_all(&dir);
            }
        }
    }
    Ok(get_compute_cache_stats(app))
}

pub fn get_compute_hardware_info() -> ComputeHardwareInfo {
    let logical_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let physical_cores = (logical_cores / 2).max(2);
    ComputeHardwareInfo {
        logical_cores,
        physical_cores,
        dml_supported: crate::sidecar_rxn::detect_dml_dll_support(),
        hardware_accel_enabled: crate::sidecar_rxn::get_onnx_hardware_accel(),
        active_onnx_device: crate::sidecar_rxn::get_onnx_active_device(),
    }
}

fn xtb_calc_cache() -> &'static Mutex<HashMap<String, XtbResult>> {
    static CACHE: OnceLock<Mutex<HashMap<String, XtbResult>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn xtb_path_cache() -> &'static Mutex<HashMap<String, XtbPathResult>> {
    static CACHE: OnceLock<Mutex<HashMap<String, XtbPathResult>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn build_xtb_cache_key(
    graph: &ChemGraph,
    solvent: Option<&str>,
    net_charge: i32,
    unpaired: u32,
    method: &str,
) -> String {
    let can_smi = to_canonical_smiles(graph);
    let sol = solvent.unwrap_or("gas");
    format!("{XTB_CACHE_SCHEMA}|{can_smi}|{sol}|chrg={net_charge}|uhf={unpaired}|m={method}")
}

fn hash_str_u64(s: &str) -> u64 {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// 将任意 XYZ 种子规范化为稳定几何摘要：按原子顺序 + 元素 + 0.02 Å 量化坐标。
/// 忽略标题/注释行与坐标文本精度差异（SDF 往返、xTB 输出保留位数不同），
/// 但不同构象（超过 0.02 Å）会得到不同摘要，避免拓扑缓存跨构象误用。
fn xyz_geometry_digest(xyz: &str) -> String {
    let mut canonical = String::new();
    for line in xyz.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }
        let (Ok(x), Ok(y), Ok(z)) = (
            parts[1].parse::<f64>(),
            parts[2].parse::<f64>(),
            parts[3].parse::<f64>(),
        ) else {
            continue;
        };
        if !x.is_finite() || !y.is_finite() || !z.is_finite() {
            continue;
        }
        let q = |v: f64| (v * 50.0).round() as i64;
        canonical.push_str(parts[0].trim());
        canonical.push('|');
        canonical.push_str(&q(x).to_string());
        canonical.push('|');
        canonical.push_str(&q(y).to_string());
        canonical.push('|');
        canonical.push_str(&q(z).to_string());
        canonical.push(';');
    }
    if canonical.is_empty() {
        canonical = xyz.split_whitespace().collect::<Vec<_>>().join(" ");
    }
    format!("{:016x}", fnv1a64(canonical.as_bytes()))
}

fn parse_xyz_atoms(xyz: &str) -> Vec<(String, [f64; 3])> {
    let mut atoms = Vec::new();
    for line in xyz.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }
        let (Ok(x), Ok(y), Ok(z)) = (
            parts[1].parse::<f64>(),
            parts[2].parse::<f64>(),
            parts[3].parse::<f64>(),
        ) else {
            continue;
        };
        if x.is_finite() && y.is_finite() && z.is_finite() {
            atoms.push((parts[0].trim().to_ascii_lowercase(), [x, y, z]));
        }
    }
    atoms
}

/// 容差比较（默认 0.02 Å），避免浮点量化网格在 0.02 Å 边界附近把同一种子误判为不同构象。
fn xyz_geometries_match(a: &str, b: &str, tol: f64) -> bool {
    let aa = parse_xyz_atoms(a);
    let bb = parse_xyz_atoms(b);
    if aa.is_empty() || aa.len() != bb.len() {
        return false;
    }
    aa.iter().zip(bb.iter()).all(|((sa, ca), (sb, cb))| {
        sa == sb
            && (0..3).all(|i| (ca[i] - cb[i]).abs() <= tol)
    })
}

fn cached_xtb_result_matches_seed(cached: &XtbResult, seed_xyz: &str) -> bool {
    cached
        .optimized_xyz
        .as_deref()
        .map(|result_xyz| xyz_geometries_match(result_xyz, seed_xyz, 0.02))
        .unwrap_or(false)
}

fn get_xtb_cache(app: &AppHandle, key: &str) -> Option<XtbResult> {
    if let Ok(guard) = xtb_calc_cache().lock() {
        if let Some(hit) = guard.get(key) {
            return Some(hit.clone());
        }
    }
    let disk_hit = read_xtb_opt_disk_cache(app, key)?;
    if let Ok(mut guard) = xtb_calc_cache().lock() {
        if guard.len() < XTB_CACHE_MAX_ENTRIES {
            guard.insert(key.to_string(), disk_hit.clone());
        }
    }
    Some(disk_hit)
}

fn put_xtb_cache(app: &AppHandle, key: &str, result: &XtbResult) {
    write_xtb_opt_disk_cache(app, key, result);
    if let Ok(mut guard) = xtb_calc_cache().lock() {
        if guard.len() >= XTB_CACHE_MAX_ENTRIES && !guard.contains_key(key) {
            // 轻量淘汰最旧的一批键而非整表清空，避免高频分子（H2O/THF 等）抖动重算
            let evict_keys: Vec<String> = guard.keys().take(XTB_CACHE_MAX_ENTRIES / 4).cloned().collect();
            for k in evict_keys {
                guard.remove(&k);
            }
        }
        guard.insert(key.to_string(), result.clone());
    }
}

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct XtbEngineStatus {
    pub available: bool,
    pub binary_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct XtbResult {
    pub optimized_coords_3d: Vec<[f64; 3]>,
    pub partial_charges: Vec<f64>,
    pub fukui_nucleophilic: Vec<f64>,  // f- (亲电进攻位点)
    pub fukui_electrophilic: Vec<f64>, // f+ (亲核进攻位点)
    pub total_energy_hartree: Option<f64>,
    pub charge_source: ComputeSource,
    #[serde(default)]
    pub optimized_xyz: Option<String>,
}

/// 临时目录 RAII 守卫：无论计算成功、超时或崩溃，退出作用域必定清理临时目录
struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// 优先使用绿色数据目录下的 `data/tmp` 作为量化计算工作目录，规避 Windows `%TEMP%` 路径引发的 gfortran `OPEN(NEWUNIT=...)` 异常
fn resolve_quantum_work_dir(app: &AppHandle, prefix: &str) -> Result<PathBuf, String> {
    static WORK_DIR_SEQ: AtomicU64 = AtomicU64::new(0);
    let seq = WORK_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let base = resolve_data_root(app)
        .map(|(root, _)| root.join("tmp"))
        .unwrap_or_else(|_| std::env::temp_dir());
    let work_dir = base.join(format!("{prefix}_{stamp}_{seq}"));
    std::fs::create_dir_all(&work_dir).map_err(|e| format!("创建临时计算目录失败: {e}"))?;
    Ok(work_dir)
}

/// 当未提供全原子 3D XYZ 时，先检查现有 3D 键长是否物理合理；
/// 若缺 3D、存在隐式氢或存在畸形键长/穿模，则强制经 chem-core 补齐显式氢并做 3D UFF 构象松弛，
/// 彻底杜绝畸形几何引发 xTB SCF 250 步不收敛或虚假高张力能。
fn build_all_atom_xyz_fallback(graph: &ChemGraph) -> String {
    let has_implicit_h = graph.atoms.iter().any(|a| a.implicit_h > 0);
    let all_have_3d = !graph.atoms.is_empty() && graph.atoms.iter().all(|a| a.pos_3d.is_some());
    let has_valid_3d_bonds = if all_have_3d {
        let pos_map: HashMap<u32, [f64; 3]> = graph
            .atoms
            .iter()
            .filter_map(|a| a.pos_3d.map(|p| (a.id, p)))
            .collect();
        graph.bonds.iter().all(|b| {
            if let (Some(p1), Some(p2)) = (pos_map.get(&b.from), pos_map.get(&b.to)) {
                let d = ((p1[0] - p2[0]).powi(2) + (p1[1] - p2[1]).powi(2) + (p1[2] - p2[2]).powi(2)).sqrt();
                d.is_finite() && (0.65..=2.65).contains(&d)
            } else {
                false
            }
        })
    } else {
        false
    };

    if !has_implicit_h && has_valid_3d_bonds {
        return export_xyz(graph, &graph.id);
    }

    let mut clean = graph.clone();
    if !has_valid_3d_bonds {
        for a in &mut clean.atoms {
            a.pos_3d = None;
        }
        chem_core::generate_2d_coords(&mut clean);
    }
    let mut expanded = chem_core::expand_explicit_hydrogens(&clean);
    chem_core::generate_3d_conformer(&mut expanded, 120);
    export_xyz(&expanded, &graph.id)
}

#[allow(dead_code)]
fn _legacy_build_all_atom_xyz_fallback(graph: &ChemGraph) -> String {
    let has_implicit_h = graph.atoms.iter().any(|a| a.implicit_h > 0);
    let all_flat = graph.atoms.iter().all(|a| a.pos_3d.is_none());
    if !has_implicit_h && !all_flat {
        return export_xyz(graph, &graph.id);
    }

    // 动态归一化 2D 键长至 ~1.45 Å（兼容像素坐标 ~42-65 px 与埃坐标 ~1.5 Å），避免原子间距过小触发 xTB ERROR STOP
    let mut cx = 0.0f64;
    let mut cy = 0.0f64;
    if !graph.atoms.is_empty() {
        for a in &graph.atoms {
            cx += a.pos_2d[0];
            cy += a.pos_2d[1];
        }
        cx /= graph.atoms.len() as f64;
        cy /= graph.atoms.len() as f64;
    }
    let atom_map: std::collections::HashMap<u32, &chem_core::AtomNode> =
        graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut bond_len_sum = 0.0f64;
    let mut bond_len_cnt = 0usize;
    for b in &graph.bonds {
        if let (Some(a1), Some(a2)) = (atom_map.get(&b.from), atom_map.get(&b.to)) {
            let d = ((a1.pos_2d[0] - a2.pos_2d[0]).powi(2) + (a1.pos_2d[1] - a2.pos_2d[1]).powi(2)).sqrt();
            if d > 1e-4 {
                bond_len_sum += d;
                bond_len_cnt += 1;
            }
        }
    }
    let scale_2d = if bond_len_cnt > 0 {
        1.45 / (bond_len_sum / bond_len_cnt as f64)
    } else {
        1.0 / 42.0
    };

    let mut coords: Vec<(String, [f64; 3])> = Vec::new();
    let mut heavy_pos: std::collections::HashMap<u32, [f64; 3]> = std::collections::HashMap::new();
    for (idx, a) in graph.atoms.iter().enumerate() {
        let sym = element_by_num(a.atomic_num).symbol.to_string();
        let p = a.pos_3d.unwrap_or([
            (a.pos_2d[0] - cx) * scale_2d,
            -(a.pos_2d[1] - cy) * scale_2d,
            if idx % 2 == 0 { 0.14 } else { -0.14 },
        ]);
        heavy_pos.insert(a.id, p);
        coords.push((sym, p));
    }

    let h_offsets: [[f64; 3]; 4] = [
        [0.0, 0.0, 1.08],
        [0.0, 0.0, -1.08],
        [0.94, 0.54, 0.36],
        [-0.94, -0.54, -0.36],
    ];
    for a in &graph.atoms {
        if a.implicit_h == 0 {
            continue;
        }
        let base = heavy_pos[&a.id];
        let mut avg = [0.0f64; 3];
        let mut n_nb = 0.0;
        for b in &graph.bonds {
            let other = if b.from == a.id {
                Some(b.to)
            } else if b.to == a.id {
                Some(b.from)
            } else {
                None
            };
            if let Some(oid) = other {
                if let Some(op) = heavy_pos.get(&oid) {
                    avg[0] += op[0] - base[0];
                    avg[1] += op[1] - base[1];
                    avg[2] += op[2] - base[2];
                    n_nb += 1.0;
                }
            }
        }
        let mut out = if n_nb > 0.0 {
            [-avg[0] / n_nb, -avg[1] / n_nb, -avg[2] / n_nb]
        } else {
            [1.0, 0.0, 0.0]
        };
        let norm = (out[0] * out[0] + out[1] * out[1] + out[2] * out[2]).sqrt();
        if norm > 1e-4 {
            out = [out[0] / norm, out[1] / norm, out[2] / norm];
        } else {
            out = [0.0, 0.0, 1.0];
        }

        for k in 0..(a.implicit_h as usize) {
            let off = h_offsets[k % 4];
            let dx = out[0] * 0.72 + off[0] * 0.65;
            let dy = out[1] * 0.72 + off[1] * 0.65;
            let dz = out[2] * 0.72 + off[2] * 0.65;
            let d = (dx * dx + dy * dy + dz * dz).sqrt().max(0.2);
            coords.push((
                "H".to_string(),
                [
                    base[0] + dx / d * 1.09,
                    base[1] + dy / d * 1.09,
                    base[2] + dz / d * 1.09,
                ],
            ));
        }
    }

    // 最小原子间距防重叠推开（确保任意两原子间距 >= 0.85 Å，防止 xTB SCF 崩溃）
    let n = coords.len();
    for _ in 0..8 {
        let mut adjusted = false;
        for i in 0..n {
            for j in (i + 1)..n {
                let dx = coords[j].1[0] - coords[i].1[0];
                let dy = coords[j].1[1] - coords[i].1[1];
                let dz = coords[j].1[2] - coords[i].1[2];
                let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                if dist < 0.85 {
                    let (ux, uy, uz) = if dist > 1e-4 {
                        (dx / dist, dy / dist, dz / dist)
                    } else {
                        (0.577, 0.577, 0.577)
                    };
                    let push = (0.90 - dist) * 0.5;
                    coords[i].1[0] -= ux * push;
                    coords[i].1[1] -= uy * push;
                    coords[i].1[2] -= uz * push;
                    coords[j].1[0] += ux * push;
                    coords[j].1[1] += uy * push;
                    coords[j].1[2] += uz * push;
                    adjusted = true;
                }
            }
        }
        if !adjusted {
            break;
        }
    }

    let mut lines = Vec::with_capacity(coords.len() + 2);
    lines.push(coords.len().to_string());
    lines.push(graph.id.clone());
    for (sym, [x, y, z]) in coords {
        lines.push(format!("{sym:<2}  {x:12.6}  {y:12.6}  {z:12.6}"));
    }
    lines.join("\n")
}

fn configure_xtb_env(cmd: &mut Command, bin: &Path) {
    configure_xtb_env_with_threads(cmd, bin, None);
}

fn configure_xtb_env_with_threads(cmd: &mut Command, bin: &Path, threads: Option<usize>) {
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let t = threads.unwrap_or_else(|| resolve_xtb_threads(24, None));
    let t_str = t.to_string();
    cmd.env("OMP_NUM_THREADS", &t_str)
        .env("MKL_NUM_THREADS", &t_str)
        .env("OPENBLAS_NUM_THREADS", &t_str)
        .env("OMP_STACKSIZE", "512M");

    if let Some(share_dir) = bin
        .parent()
        .and_then(|p| p.parent())
        .map(|p| p.join("share").join("xtb"))
    {
        if share_dir.exists() {
            cmd.env("XTBPATH", share_dir);
        }
    }
}

fn find_xtb_in_root(base: &Path, bin_name: &str) -> Option<PathBuf> {
    let candidates = [
        base.join("sidecar").join("xtb").join("bin").join(bin_name),
        base.join("sidecar").join("xtb").join(bin_name),
        base.join("sidecar")
            .join("xtb")
            .join("stage")
            .join("bin")
            .join(bin_name),
        base.join("sidecar").join(bin_name),
        base.join("binaries").join(bin_name),
        base.join("binaries").join("xtb").join(bin_name),
        base.join("binaries").join("xtb").join("bin").join(bin_name),
        base.join("binaries")
            .join("xtb")
            .join("stage")
            .join("bin")
            .join(bin_name),
    ];
    candidates.into_iter().find(|c| c.exists())
}

/// 优先定位用户指定路径、程序同级 `<exe_dir>/sidecar` 与 `<exe_dir>/data`、其次 `%APPDATA%` 数据目录与随包 `binaries/`，最后回退系统 PATH
pub fn resolve_xtb_binary(app: &AppHandle, custom_path: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = custom_path.filter(|s| !s.trim().is_empty()) {
        let pb = PathBuf::from(p.trim());
        if pb.exists() {
            return Some(pb);
        }
    }

    let bin_name = if cfg!(target_os = "windows") {
        "xtb.exe"
    } else {
        "xtb"
    };

    // 1. 优先程序同级 <exe_dir>/sidecar 与 <exe_dir>/data（Extended 便携版与 NSIS 安装版开箱即用）
    if let Ok(exe_dir) = std::env::current_exe().and_then(|p| {
        p.parent()
            .map(|d| d.to_path_buf())
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "no parent"))
    }) {
        if let Some(found) = find_xtb_in_root(&exe_dir, bin_name) {
            return Some(found);
        }
        if let Some(found) = find_xtb_in_root(&exe_dir.join("data"), bin_name) {
            return Some(found);
        }
        for candidate in [
            exe_dir.join("binaries").join(bin_name),
            exe_dir.join(bin_name),
        ] {
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    // 2. 回退到 resolve_data_root（便携 data/ 或 %APPDATA%）
    if let Ok((data_root, _)) = resolve_data_root(app) {
        if let Some(found) = find_xtb_in_root(&data_root, bin_name) {
            return Some(found);
        }
    }

    // 3. 检查安装包内置 resource_dir
    if let Ok(res_dir) = app.path().resource_dir() {
        if let Some(found) = find_xtb_in_root(&res_dir, bin_name) {
            return Some(found);
        }
    }

    // 4. 回退检查系统 PATH
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    None
}

pub fn check_xtb_status(app: &AppHandle, custom_path: Option<&str>) -> XtbEngineStatus {
    match resolve_xtb_binary(app, custom_path) {
        Some(path) => XtbEngineStatus {
            available: true,
            binary_path: Some(path.to_string_lossy().to_string()),
            message: "GFN2-xTB 半经验量子化学引擎已就绪".to_string(),
        },
        None => XtbEngineStatus {
            available: false,
            binary_path: None,
            message: "未检测到 xtb 可执行文件（可放入 src-tauri/binaries/ 或配置本机 xtb 路径）"
                .to_string(),
        },
    }
}

fn parse_xyz_coords(xyz_text: &str) -> Vec<[f64; 3]> {
    let mut coords = Vec::new();
    for line in xyz_text.lines().skip(2) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 4 {
            if let (Ok(x), Ok(y), Ok(z)) = (
                parts[1].parse::<f64>(),
                parts[2].parse::<f64>(),
                parts[3].parse::<f64>(),
            ) {
                coords.push([x, y, z]);
            }
        }
    }
    coords
}

fn parse_charges_file(path: &Path) -> Vec<f64> {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.trim().parse::<f64>().ok())
        .map(|q| (q * 1000.0).round() / 1000.0)
        .collect()
}

fn parse_vfukui_stdout(stdout: &str, n_atoms: usize) -> (Vec<f64>, Vec<f64>, Option<f64>) {
    let mut f_plus = vec![0.0; n_atoms];
    let mut f_minus = vec![0.0; n_atoms];
    let mut total_energy = None;
    let mut in_fukui = false;

    for line in stdout.lines() {
        if line.contains("TOTAL ENERGY") {
            for tok in line.split_whitespace() {
                if let Ok(val) = tok.parse::<f64>() {
                    total_energy = Some(val);
                    break;
                }
            }
        }
        if line.contains("f(+)") && line.contains("f(-)") {
            in_fukui = true;
            continue;
        }
        if in_fukui {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with("---") {
                if f_plus.iter().any(|&v| v != 0.0) {
                    in_fukui = false;
                }
                continue;
            }
            let cols: Vec<&str> = trimmed.split_whitespace().collect();
            // 格式示例: "1C  0.123  0.045  0.084"
            if cols.len() >= 4 {
                let idx_str: String = cols[0].chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(atom_1based) = idx_str.parse::<usize>() {
                    if atom_1based >= 1 && atom_1based <= n_atoms {
                        if let (Ok(fp), Ok(fm)) = (cols[1].parse::<f64>(), cols[2].parse::<f64>()) {
                            f_plus[atom_1based - 1] = (fp * 1000.0).round() / 1000.0;
                            f_minus[atom_1based - 1] = (fm * 1000.0).round() / 1000.0;
                        }
                    }
                }
            }
        }
    }

    (f_minus, f_plus, total_energy)
}

/// 在隔离临时目录中异步执行 GFN2-xTB / GFN-FF（支持全原子 3D 输入、--opt 优化 + --vfukui 福井指数、多线程、磁盘缓存、过期取消与可配超时）
pub async fn run_xtb_calculation(
    app: &AppHandle,
    graph: &ChemGraph,
    custom_path: Option<&str>,
    xyz_override: Option<&str>,
    solvent: Option<&str>,
    options: Option<&XtbRunOptions>,
    mut cancel_rx: oneshot::Receiver<()>,
) -> Result<XtbResult, String> {
    let bin = resolve_xtb_binary(app, custom_path)
        .ok_or_else(|| "未检测到 xtb 可执行文件（可将 xtb.exe 放至 data/binaries/xtb/ 或在设置中指定路径）".to_string())?;

    let work_dir = resolve_quantum_work_dir(app, "carbene_xtb")?;
    let _guard = TempDirGuard(work_dir.clone());

    let xyz_text = xyz_override
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| build_all_atom_xyz_fallback(graph));
    let n_xyz_atoms: usize = xyz_text
        .lines()
        .next()
        .and_then(|l| l.trim().parse::<usize>().ok())
        .unwrap_or(graph.atoms.len())
        .max(graph.atoms.len());

    let input_xyz = work_dir.join("input.xyz");
    std::fs::write(&input_xyz, &xyz_text).map_err(|e| format!("写入 XYZ 失败: {e}"))?;

    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let unpaired: u32 = graph.atoms.iter().map(|a| a.radical_electrons as u32).sum();

    let safe_solvent = solvent
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));

    let method = match options.and_then(|o| o.method.as_deref()) {
        Some("gfnff") => "gfnff",
        _ => "gfn2",
    };
    let threads = resolve_xtb_threads(n_xyz_atoms, options);
    let mut timeout_secs = options
        .and_then(|o| o.timeout_secs)
        .unwrap_or(30)
        .clamp(5, 300);
    // 小分子（<= 12 原子）强制收紧总预算，绝不允许因重试叠加卡住 2 分钟
    if n_xyz_atoms <= 12 {
        timeout_secs = timeout_secs.min(25);
    }
    let deadline = tokio::time::Instant::now() + Duration::from_secs(timeout_secs);
    let per_attempt_cap = if n_xyz_atoms <= 12 { 12 } else { timeout_secs };

    // 双层缓存：
    // L1 几何键 = topology + 种子几何摘要（相同初始构型必中，绝无跨构象串结果）；
    // L2 拓扑键 = topology（仅当无自定义种子，或传入种子等于缓存结果几何——即对上次优化结果再次优化——才允许复用）。
    let override_present = xyz_override
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let seed_digest = xyz_geometry_digest(&xyz_text);
    let topology_key = build_xtb_cache_key(graph, safe_solvent, net_charge, unpaired, method);
    let geometry_key = format!("{topology_key}|geom={seed_digest}");
    if let Some(hit) = get_xtb_cache(app, &geometry_key) {
        return Ok(hit);
    }
    if let Some(hit) = get_xtb_cache(app, &topology_key) {
        let can_reuse_topology =
            !override_present || cached_xtb_result_matches_seed(&hit, &xyz_text);
        if can_reuse_topology {
            // 把已验证可复用的结果提升到当前几何键，后续同种子直接走 L1
            put_xtb_cache(app, &geometry_key, &hit);
            return Ok(hit);
        }
    }

    let needs_high_etemp = net_charge != 0
        || graph.atoms.iter().any(|a| {
            a.formal_charge != 0
                || matches!(
                    a.atomic_num,
                    3 | 4 | 11 | 12 | 13 | 19 | 20..=31 | 37..=50 | 55..=84
                )
        });

    let run_once = |opt_level: &str, etemp: Option<&str>, solvent_opt: Option<&str>| {
        let mut cmd = Command::new(&bin);
        configure_xtb_env_with_threads(&mut cmd, &bin, Some(threads));
        cmd.current_dir(&work_dir)
            .arg("input.xyz")
            .arg("--opt")
            .arg(opt_level)
            .arg("--norestart")
            .arg("-P")
            .arg(threads.to_string())
            .arg("--chrg")
            .arg(net_charge.to_string())
            .arg("--uhf")
            .arg(unpaired.to_string());
        if method == "gfnff" {
            cmd.arg("--gfnff");
        }
        if let Some(et) = etemp {
            if method != "gfnff" {
                cmd.arg("--etemp").arg(et);
            }
        }
        if let Some(sol) = solvent_opt {
            cmd.arg("--alpb").arg(sol);
        }
        cmd.stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        cmd
    };

    let mut cmd = run_once(
        "normal",
        if needs_high_etemp { Some("500") } else { None },
        safe_solvent,
    );

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 xTB 子进程失败: {e}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut out, &mut buf).await;
        }
        buf
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
        }
        buf
    });

    let first_wait = deadline
        .saturating_duration_since(tokio::time::Instant::now())
        .min(Duration::from_secs(per_attempt_cap));
    let mut status = tokio::select! {
        _ = &mut cancel_rx => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("计算已取消".to_string());
        }
        _ = tokio::time::sleep(first_wait) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(format!("xTB 计算超过 {} 秒已自动中止", first_wait.as_secs()));
        }
        res = child.wait() => {
            res.map_err(|e| format!("等待 xTB 子进程异常: {e}"))?
        }
    };

    let mut stdout_bytes = stdout_task.await.unwrap_or_default();
    let mut stderr_bytes = stderr_task.await.unwrap_or_default();

    // 对含金属/离子碎片体系，若默认气相 --opt normal 不收敛，自动以 --opt loose --etemp 1000 (+ --alpb water) 重试一次（共享总超时预算）
    let rem_retry = deadline.saturating_duration_since(tokio::time::Instant::now());
    if !status.success() && needs_high_etemp && rem_retry >= Duration::from_secs(3) {
        let retry_wait = rem_retry.min(Duration::from_secs(per_attempt_cap));
        let retry_solvent = safe_solvent.or(Some("water"));
        let mut retry_cmd = run_once("loose", Some("1000"), retry_solvent);
        if let Ok(mut retry_child) = retry_cmd.spawn() {
            let r_out = retry_child.stdout.take();
            let r_err = retry_child.stderr.take();
            let r_out_task = tokio::spawn(async move {
                let mut buf = Vec::new();
                if let Some(mut out) = r_out {
                    let _ = tokio::io::AsyncReadExt::read_to_end(&mut out, &mut buf).await;
                }
                buf
            });
            let r_err_task = tokio::spawn(async move {
                let mut buf = Vec::new();
                if let Some(mut err) = r_err {
                    let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
                }
                buf
            });
            let retry_res = tokio::select! {
                _ = &mut cancel_rx => {
                    let _ = retry_child.kill().await;
                    let _ = retry_child.wait().await;
                    return Err("计算已取消".to_string());
                }
                _ = tokio::time::sleep(retry_wait) => {
                    let _ = retry_child.kill().await;
                    let _ = retry_child.wait().await;
                    None
                }
                res = retry_child.wait() => res.ok()
            };
            if let Some(rs) = retry_res {
                let ro = r_out_task.await.unwrap_or_default();
                let re = r_err_task.await.unwrap_or_default();
                if rs.success() {
                    status = rs;
                    stdout_bytes = ro;
                    stderr_bytes = re;
                }
            }
        }
    }

    // 若 GFN2-xTB 对强离子/多碎片盐（如 Al(OH)3 离子对）仍不收敛，自动降级至 GFN-FF --opt loose 兜底优化（共享总超时预算）
    let rem_ff = deadline.saturating_duration_since(tokio::time::Instant::now());
    if !status.success() && method != "gfnff" && rem_ff >= Duration::from_secs(3) {
        let ff_wait = rem_ff.min(Duration::from_secs(per_attempt_cap));
        let mut ff_cmd = Command::new(&bin);
        configure_xtb_env_with_threads(&mut ff_cmd, &bin, Some(threads));
        ff_cmd
            .current_dir(&work_dir)
            .arg("input.xyz")
            .arg("--gfnff")
            .arg("--opt")
            .arg("loose")
            .arg("--norestart")
            .arg("-P")
            .arg(threads.to_string())
            .arg("--chrg")
            .arg(net_charge.to_string())
            .arg("--uhf")
            .arg(unpaired.to_string());
        if let Some(sol) = safe_solvent.or(Some("water")) {
            ff_cmd.arg("--alpb").arg(sol);
        }
        ff_cmd
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        if let Ok(mut ff_child) = ff_cmd.spawn() {
            let f_out = ff_child.stdout.take();
            let f_err = ff_child.stderr.take();
            let f_out_task = tokio::spawn(async move {
                let mut buf = Vec::new();
                if let Some(mut out) = f_out {
                    let _ = tokio::io::AsyncReadExt::read_to_end(&mut out, &mut buf).await;
                }
                buf
            });
            let f_err_task = tokio::spawn(async move {
                let mut buf = Vec::new();
                if let Some(mut err) = f_err {
                    let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
                }
                buf
            });
            let ff_res = tokio::select! {
                _ = &mut cancel_rx => {
                    let _ = ff_child.kill().await;
                    let _ = ff_child.wait().await;
                    return Err("计算已取消".to_string());
                }
                _ = tokio::time::sleep(ff_wait) => {
                    let _ = ff_child.kill().await;
                    let _ = ff_child.wait().await;
                    None
                }
                res = ff_child.wait() => res.ok()
            };
            if let Some(fs) = ff_res {
                let fo = f_out_task.await.unwrap_or_default();
                let fe = f_err_task.await.unwrap_or_default();
                if fs.success() {
                    status = fs;
                    stdout_bytes = fo;
                    stderr_bytes = fe;
                }
            }
        }
    }

    if !status.success() {
        let stderr = String::from_utf8_lossy(&stderr_bytes);
        let stdout = String::from_utf8_lossy(&stdout_bytes);
        let stdout_diag: Vec<&str> = stdout
            .lines()
            .map(|l| l.trim())
            .filter(|l| {
                !l.is_empty()
                    && (l.contains("ERROR")
                        || l.contains("error")
                        || l.contains("WARNING")
                        || l.contains("failed")
                        || l.contains("close")
                        || l.contains("charge")
                        || l.contains("uhf")
                        || l.contains("converg"))
            })
            .rev()
            .take(4)
            .collect();
        let stdout_tail: Vec<&str> = if !stdout_diag.is_empty() {
            stdout_diag.into_iter().rev().collect()
        } else {
            stdout
                .lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty())
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect()
        };
        let stderr_head: Vec<&str> = stderr
            .lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty())
            .take(3)
            .collect();
        let mut parts = Vec::new();
        if !stdout_tail.is_empty() {
            parts.push(format!("stdout: {}", stdout_tail.join(" | ")));
        }
        if !stderr_head.is_empty() {
            parts.push(format!("stderr: {}", stderr_head.join(" | ")));
        }
        let err_hint = if parts.is_empty() {
            "未知错误".to_string()
        } else {
            parts.join(" ; ")
        };
        return Err(format!("xTB 返回非零退出码 ({:?}): {}", status.code(), err_hint));
    }

    let opt_xyz_path = work_dir.join("xtbopt.xyz");
    let optimized_xyz = if opt_xyz_path.exists() {
        std::fs::read_to_string(&opt_xyz_path).ok()
    } else {
        None
    };
    let optimized_coords_3d = optimized_xyz
        .as_deref()
        .map(parse_xyz_coords)
        .unwrap_or_default();

    let partial_charges = parse_charges_file(&work_dir.join("charges"));
    let stdout_str = String::from_utf8_lossy(&stdout_bytes);
    let (_, _, total_energy_hartree) = parse_vfukui_stdout(&stdout_str, n_xyz_atoms);

    // 第二步：对优化后的几何快速执行单点 --vfukui（~0.05s）获取真实福井 f(+)/f(-) 指数
    let mut fukui_nucleophilic = vec![0.0; n_xyz_atoms];
    let mut fukui_electrophilic = vec![0.0; n_xyz_atoms];
    let fukui_input = if opt_xyz_path.exists() {
        "xtbopt.xyz"
    } else {
        "input.xyz"
    };
    let mut fcmd = Command::new(&bin);
    configure_xtb_env_with_threads(&mut fcmd, &bin, Some(threads));
    fcmd.current_dir(&work_dir)
        .arg(fukui_input)
        .arg("--vfukui")
        .arg("--norestart")
        .arg("-P")
        .arg(threads.to_string())
        .arg("--chrg")
        .arg(net_charge.to_string())
        .arg("--uhf")
        .arg(unpaired.to_string());
    if let Some(sol) = safe_solvent {
        fcmd.arg("--alpb").arg(sol);
    }
    if let Ok(Ok(fout)) =
        tokio::time::timeout(Duration::from_secs(15), fcmd.output()).await
    {
        if fout.status.success() {
            let f_stdout = String::from_utf8_lossy(&fout.stdout);
            let (fm, fp, _) = parse_vfukui_stdout(&f_stdout, n_xyz_atoms);
            fukui_nucleophilic = fm;
            fukui_electrophilic = fp;
        }
    }

    let result = XtbResult {
        optimized_coords_3d,
        partial_charges,
        fukui_nucleophilic,
        fukui_electrophilic,
        total_energy_hartree,
        charge_source: ComputeSource::XtbL3,
        optimized_xyz,
    };

    put_xtb_cache(app, &geometry_key, &result);
    put_xtb_cache(app, &topology_key, &result);

    Ok(result)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaEngineStatus {
    pub available: bool,
    pub binary_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuantumCubeFreqResult {
    pub engine: String,
    pub optimized_coords_3d: Vec<[f64; 3]>,
    pub total_energy_hartree: Option<f64>,
    pub cube_file_name: Option<String>,
    pub cube_content: Option<String>,
    /// 当 .cube 体积较大 (>256 KB) 时通过 Tauri v2 二进制 IPC `fetch_cube_blob` 零 JSON 拷贝拉取
    #[serde(default)]
    pub cube_blob_id: Option<String>,
    #[serde(default)]
    pub cube_size_bytes: Option<usize>,
    pub vibration_output_text: Option<String>,
    pub summary: String,
}

pub fn resolve_orca_binary(app: &AppHandle, custom_path: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = custom_path.filter(|s| !s.trim().is_empty()) {
        let pb = PathBuf::from(p.trim());
        if pb.exists() {
            return Some(pb);
        }
    }

    let bin_name = if cfg!(target_os = "windows") {
        "orca.exe"
    } else {
        "orca"
    };

    if let Ok((data_root, _)) = resolve_data_root(app) {
        for candidate in [
            data_root.join("binaries").join(bin_name),
            data_root.join("binaries").join("orca").join(bin_name),
        ] {
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("binaries").join(bin_name);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn check_orca_status(app: &AppHandle, custom_path: Option<&str>) -> OrcaEngineStatus {
    match resolve_orca_binary(app, custom_path) {
        Some(path) => OrcaEngineStatus {
            available: true,
            binary_path: Some(path.to_string_lossy().to_string()),
            message: "ORCA 量子化学引擎已就绪（支持自动回读 .cube 与简正频率）".to_string(),
        },
        None => OrcaEngineStatus {
            available: false,
            binary_path: None,
            message: "未检测到本机 ORCA 可执行文件（可安装 ORCA 并加入 PATH，或在设置中指定路径）"
                .to_string(),
        },
    }
}

fn read_first_cube_in_dir(dir: &Path) -> (Option<String>, Option<String>) {
    if let Ok(entries) = std::fs::read_dir(dir) {
        let mut cube_files: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension()
                    .and_then(|s| s.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("cube") || ext.eq_ignore_ascii_case("cub"))
                    .unwrap_or(false)
            })
            .collect();
        cube_files.sort();
        if let Some(first) = cube_files.first() {
            if let Ok(content) = std::fs::read_to_string(first) {
                let name = first
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "orbital.cube".to_string());
                return (Some(name), Some(content));
            }
        }
    }
    (None, None)
}

/// 一键运行本地 GFN2-xTB 几何优化 + Hessian 频率分析（--ohess），自动回读 g98.out 简正振动模态与 .cube 文件
pub async fn run_xtb_freq_and_cube(
    app: &AppHandle,
    graph: &ChemGraph,
    custom_path: Option<&str>,
    xyz_override: Option<&str>,
    mut cancel_rx: oneshot::Receiver<()>,
) -> Result<QuantumCubeFreqResult, String> {
    let bin = resolve_xtb_binary(app, custom_path)
        .ok_or_else(|| "未检测到 xtb 可执行文件（可将 xtb.exe 放至 data/binaries/xtb/ 或在设置中指定路径）".to_string())?;

    let work_dir = resolve_quantum_work_dir(app, "carbene_xtb_freq")?;
    let _guard = TempDirGuard(work_dir.clone());

    let xyz_text = xyz_override
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| build_all_atom_xyz_fallback(graph));
    let input_xyz = work_dir.join("input.xyz");
    std::fs::write(&input_xyz, &xyz_text).map_err(|e| format!("写入 XYZ 失败: {e}"))?;

    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let unpaired: u32 = graph.atoms.iter().map(|a| a.radical_electrons as u32).sum();

    let mut cmd = Command::new(&bin);
    configure_xtb_env(&mut cmd, &bin);
    cmd.current_dir(&work_dir)
        .arg("input.xyz")
        .arg("--ohess")
        .arg("--molden")
        .arg("--norestart")
        .arg("--chrg")
        .arg(net_charge.to_string())
        .arg("--uhf")
        .arg(unpaired.to_string())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 xTB 频率计算子进程失败: {e}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut out, &mut buf).await;
        }
        buf
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
        }
        buf
    });

    let status = tokio::select! {
        _ = &mut cancel_rx => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("xTB 频率计算已取消".to_string());
        }
        _ = tokio::time::sleep(Duration::from_secs(60)) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("xTB 频率计算超过 60 秒已自动中止".to_string());
        }
        res = child.wait() => {
            res.map_err(|e| format!("等待 xTB 子进程异常: {e}"))?
        }
    };

    let stdout_bytes = stdout_task.await.unwrap_or_default();
    let stderr_bytes = stderr_task.await.unwrap_or_default();
    if !status.success() {
        let stderr = String::from_utf8_lossy(&stderr_bytes);
        return Err(format!(
            "xTB --ohess 返回非零退出码 ({:?}): {}",
            status.code(),
            stderr.lines().take(4).collect::<Vec<_>>().join(" ")
        ));
    }

    let opt_xyz_path = work_dir.join("xtbopt.xyz");
    let optimized_coords_3d = if opt_xyz_path.exists() {
        parse_xyz_coords(&std::fs::read_to_string(&opt_xyz_path).unwrap_or_default())
    } else {
        Vec::new()
    };

    let stdout_str = String::from_utf8_lossy(&stdout_bytes);
    let (_, _, total_energy_hartree) = parse_vfukui_stdout(&stdout_str, graph.atoms.len());
    let g98_path = work_dir.join("g98.out");
    let vibration_output_text = if g98_path.exists() {
        std::fs::read_to_string(&g98_path).ok()
    } else {
        None
    };
    let (cube_file_name, cube_content) = read_first_cube_in_dir(&work_dir);

    Ok(QuantumCubeFreqResult {
        engine: "xtb".to_string(),
        optimized_coords_3d,
        total_energy_hartree,
        cube_file_name,
        cube_content,
        cube_blob_id: None,
        cube_size_bytes: None,
        vibration_output_text,
        summary: "GFN2-xTB --ohess 优化与简正振动频率计算完成".to_string(),
    })
}

/// 一键运行本地 ORCA DFT (Opt Freq + 电子密度/轨道 Cube)，自动回读 .cube 与简正振动频率
pub async fn run_orca_calculation(
    app: &AppHandle,
    graph: &ChemGraph,
    method_line: Option<&str>,
    custom_path: Option<&str>,
    xyz_override: Option<&str>,
    mut cancel_rx: oneshot::Receiver<()>,
) -> Result<QuantumCubeFreqResult, String> {
    let bin = resolve_orca_binary(app, custom_path)
        .ok_or_else(|| "本机尚未安装 ORCA（学术免费软件，需至 orcaforum.kofo.mpg.de 下载并加入 PATH 或放入 data/binaries/orca/；可先点击「ORCA .inp」导出输入文件）".to_string())?;

    let work_dir = resolve_quantum_work_dir(app, "carbene_orca")?;
    let _guard = TempDirGuard(work_dir.clone());

    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let unpaired: u32 = graph.atoms.iter().map(|a| a.radical_electrons as u32).sum();
    let mult = unpaired + 1;
    let xyz_full = xyz_override
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| build_all_atom_xyz_fallback(graph));
    let xyz_body: String = xyz_full.lines().skip(2).collect::<Vec<_>>().join("\n");

    let header = method_line
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("! B3LYP def2-SVP Opt Freq");

    let inp_content = format!(
        "{header}\n%plots\n  dim1 40\n  dim2 40\n  dim3 40\n  Format Gaussian_Cube\n  ElDens(\"orca_eldens.cube\");\nend\n* xyz {net_charge} {mult}\n{xyz_body}\n*\n"
    );
    let inp_path = work_dir.join("job.inp");
    std::fs::write(&inp_path, inp_content).map_err(|e| format!("写入 ORCA 输入文件失败: {e}"))?;

    let mut cmd = Command::new(&bin);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.current_dir(&work_dir)
        .arg("job.inp")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 ORCA 子进程失败: {e}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut out, &mut buf).await;
        }
        buf
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
        }
        buf
    });

    let status = tokio::select! {
        _ = &mut cancel_rx => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("ORCA 计算已取消".to_string());
        }
        _ = tokio::time::sleep(Duration::from_secs(180)) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("ORCA 计算超过 180 秒已自动中止".to_string());
        }
        res = child.wait() => {
            res.map_err(|e| format!("等待 ORCA 子进程异常: {e}"))?
        }
    };

    let stdout_bytes = stdout_task.await.unwrap_or_default();
    let stderr_bytes = stderr_task.await.unwrap_or_default();
    let stdout_str = String::from_utf8_lossy(&stdout_bytes).to_string();

    if !status.success() && !stdout_str.contains("ORCA TERMINATED NORMALLY") {
        let stderr = String::from_utf8_lossy(&stderr_bytes);
        return Err(format!(
            "ORCA 运行失败 ({:?}): {}",
            status.code(),
            stderr.lines().take(4).collect::<Vec<_>>().join(" ")
        ));
    }

    let opt_xyz_path = work_dir.join("job.xyz");
    let optimized_coords_3d = if opt_xyz_path.exists() {
        parse_xyz_coords(&std::fs::read_to_string(&opt_xyz_path).unwrap_or_default())
    } else {
        Vec::new()
    };

    let mut total_energy_hartree = None;
    for line in stdout_str.lines() {
        if line.contains("FINAL SINGLE POINT ENERGY") {
            if let Some(last) = line.split_whitespace().last() {
                if let Ok(val) = last.parse::<f64>() {
                    total_energy_hartree = Some(val);
                }
            }
        }
    }

    let (cube_file_name, cube_content) = read_first_cube_in_dir(&work_dir);

    Ok(QuantumCubeFreqResult {
        engine: "orca".to_string(),
        optimized_coords_3d,
        total_energy_hartree,
        cube_file_name,
        cube_content,
        cube_blob_id: None,
        cube_size_bytes: None,
        vibration_output_text: Some(stdout_str),
        summary: format!("ORCA ({header}) 优化、频率与 Cube 计算完成"),
    })
}

/// 一键从官方 GitHub Releases (grimme-lab/xtb v6.7.1) 下载并解压 GFN2-xTB 至本地 data/binaries/xtb/
pub async fn download_xtb_binary(
    app: &AppHandle,
    mirror_prefix: Option<&str>,
) -> Result<XtbEngineStatus, String> {
    let (data_root, _) = resolve_data_root(app)?;
    let target_dir = data_root.join("binaries").join("xtb");
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("创建 xtb 目标目录失败: {e}"))?;

    // v6.8.0 起资产名带后端后缀（openblas / ifx-mkl）；macOS 资产只有 v6.8.0 才有
    // （v6.7.1 没有 mac 包，原先一键安装必 404）。Linux 另加 aarch64 支持。
    let (asset_name, is_zip) = if cfg!(target_os = "windows") {
        ("xtb-6.8.0-windows-x86_64-openblas.zip", true)
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            ("xtb-6.8.0-macos-arm64-openblas.tar.xz", false)
        } else {
            ("xtb-6.8.0-macos-x86_64-openblas.tar.xz", false)
        }
    } else if cfg!(target_arch = "aarch64") {
        ("xtb-6.8.0-linux-aarch64-openblas.tar.xz", false)
    } else {
        ("xtb-6.8.0-linux-x86_64-ifx-mkl.tar.xz", false)
    };

    let base_url = format!(
        "https://github.com/grimme-lab/xtb/releases/download/v6.8.0/{asset_name}"
    );
    let download_url = match mirror_prefix.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), base_url),
        None => base_url,
    };

    let client = crate::sidecar_onnx_suite::apply_network_proxy(
        reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .user_agent(concat!("Carbene-Desktop/", env!("CARGO_PKG_VERSION"))),
    )
    .build()
    .map_err(|e| format!("初始化下载客户端失败: {e}"))?;

    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("请求 xTB 发行包失败 ({download_url}): {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "下载 xTB 失败，HTTP 状态码 {}（可尝试填写 GitHub 镜像前缀，如 https://ghfast.top）",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取 xTB 压缩包数据失败: {e}"))?;

    let archive_path = target_dir.join(asset_name);
    std::fs::write(&archive_path, &bytes)
        .map_err(|e| format!("写入 xTB 压缩包失败: {e}"))?;

    // 解压到 data/binaries/xtb（strip-components=1 去除顶层版本号目录）
    let extract_res = if is_zip {
        #[cfg(target_os = "windows")]
        {
            let mut cmd = Command::new("powershell");
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                    archive_path.to_string_lossy().replace('\'', "''"),
                    target_dir.to_string_lossy().replace('\'', "''")
                ),
            ])
            .output()
            .await
        }
        #[cfg(not(target_os = "windows"))]
        {
            Command::new("unzip")
                .args([
                    "-o",
                    &archive_path.to_string_lossy(),
                    "-d",
                    &target_dir.to_string_lossy(),
                ])
                .output()
                .await
        }
    } else {
        Command::new("tar")
            .args([
                "-xf",
                &archive_path.to_string_lossy(),
                "-C",
                &target_dir.to_string_lossy(),
                "--strip-components=1",
            ])
            .output()
            .await
    };

    let _ = std::fs::remove_file(&archive_path);

    let out = extract_res.map_err(|e| format!("解压 xTB 压缩包失败: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "解压 xTB 失败: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    // 若 zip 解压出了嵌套目录（如 xtb-dist/bin/xtb.exe），自动提升一层或确保 resolve_xtb_binary 可找到
    if let Ok(entries) = std::fs::read_dir(&target_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join("bin").is_dir() && p.file_name().and_then(|n| n.to_str()) != Some("bin") {
                let src_bin = p.join("bin");
                let dst_bin = target_dir.join("bin");
                let _ = std::fs::create_dir_all(&dst_bin);
                if let Ok(files) = std::fs::read_dir(&src_bin) {
                    for f in files.flatten() {
                        let fp = f.path();
                        if let Some(name) = fp.file_name() {
                            let _ = std::fs::copy(&fp, dst_bin.join(name));
                        }
                    }
                }
                let src_share = p.join("share");
                if src_share.is_dir() {
                    let dst_share = target_dir.join("share");
                    let _ = std::fs::create_dir_all(&dst_share);
                    if let Ok(s_entries) = std::fs::read_dir(&src_share) {
                        for se in s_entries.flatten() {
                            let sp = se.path();
                            if sp.is_dir() {
                                if let Some(sname) = sp.file_name() {
                                    let sub_dst = dst_share.join(sname);
                                    let _ = std::fs::create_dir_all(&sub_dst);
                                    if let Ok(sf) = std::fs::read_dir(&sp) {
                                        for item in sf.flatten() {
                                            if let Some(iname) = item.path().file_name() {
                                                let _ = std::fs::copy(item.path(), sub_dst.join(iname));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let bin_path = target_dir.join("bin").join("xtb");
        if bin_path.exists() {
            if let Ok(meta) = std::fs::metadata(&bin_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = std::fs::set_permissions(&bin_path, perms);
            }
        }
    }

    Ok(check_xtb_status(app, None))
}


/// Layer 2 GFN2-xTB reaction path search result (`xtb reactant.xyz --path product.xyz`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct XtbPathResult {
    pub barrier_kj_mol: Option<f64>,
    pub reaction_energy_kj_mol: Option<f64>,
    pub path_points: usize,
    pub engine: String,
    pub summary: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path_xyz: Option<String>,
    #[serde(default)]
    pub from_cache: bool,
}

pub const XTB_PATH_PROGRESS_EVENT: &str = "xtb-path-progress";

#[derive(Debug, Clone, Serialize)]
pub struct XtbPathProgressEvent {
    pub stage: String,
    pub step: usize,
    pub total_steps: usize,
    pub percent: u8,
    pub message: String,
}

fn emit_xtb_path_progress(
    app: &AppHandle,
    stage: &str,
    step: usize,
    total_steps: usize,
    percent: u8,
    message: &str,
) {
    let _ = app.emit(
        XTB_PATH_PROGRESS_EVENT,
        XtbPathProgressEvent {
            stage: stage.to_string(),
            step,
            total_steps,
            percent,
            message: message.to_string(),
        },
    );
}

fn xtb_path_disk_cache_file(app: &AppHandle, path_cache_key: &str) -> Option<PathBuf> {
    let (root, _) = resolve_data_root(app).ok()?;
    let dir = root.join("cache").join("xtb_path");
    Some(dir.join(format!("{:016x}.json", hash_str_u64(path_cache_key))))
}

fn read_xtb_path_disk_cache(app: &AppHandle, path_cache_key: &str) -> Option<XtbPathResult> {
    let p = xtb_path_disk_cache_file(app, path_cache_key)?;
    let raw = std::fs::read_to_string(p).ok()?;
    let mut parsed: XtbPathResult = serde_json::from_str(&raw).ok()?;
    parsed.from_cache = true;
    Some(parsed)
}

fn write_xtb_path_disk_cache(app: &AppHandle, path_cache_key: &str, result: &XtbPathResult) {
    let Some(path) = xtb_path_disk_cache_file(app, path_cache_key) else {
        return;
    };
    let Some(dir) = path.parent() else {
        return;
    };
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    if let Ok(mut entries) = std::fs::read_dir(dir).map(|rd| rd.flatten().collect::<Vec<_>>()) {
        if entries.len() >= 64 {
            entries.sort_by_key(|e| {
                e.metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(SystemTime::UNIX_EPOCH)
            });
            for old in entries.iter().take(entries.len() - 63) {
                let _ = std::fs::remove_file(old.path());
            }
        }
    }
    if let Ok(json) = serde_json::to_string(result) {
        let _ = std::fs::write(path, json);
    }
}

/// Optional MLIP (AIMNet2 / MACE) engine slot reserved for drop-in replacement of xTB.
#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlipEngineSlot {
    pub engine_name: String,
    pub available: bool,
    pub supports_elements: Vec<String>,
    pub message: String,
}

#[allow(dead_code)]
pub fn inspect_mlip_slot() -> MlipEngineSlot {
    MlipEngineSlot {
        engine_name: "AIMNet2 / MACE (Reserved Slot)".to_string(),
        available: false,
        supports_elements: vec![
            "H", "B", "C", "N", "O", "F", "Si", "P", "S", "Cl", "As", "Se", "Br", "I",
        ]
        .into_iter()
        .map(String::from)
        .collect(),
        message: "MLIP 槽位已预留（Phase 2 接入 AIMNet2 / MACE ONNX 或 Python 权重后可无 SCF 崩溃计算 ΔG 与 ΔG‡）".to_string(),
    }
}

/// Run GFN2-xTB pathfinder (`xtb reactant.xyz --path product.xyz`) to estimate approximate ΔG‡ barrier.
pub async fn run_xtb_path(
    app: &AppHandle,
    reactant_xyz: &str,
    product_xyz: &str,
    net_charge: i32,
    unpaired: u32,
    solvent: Option<&str>,
    custom_path: Option<&str>,
    options: Option<&XtbRunOptions>,
) -> Result<XtbPathResult, String> {
    let bin = resolve_xtb_binary(app, custom_path)
        .ok_or_else(|| "未检测到 xtb 可执行文件，无法执行 --path 能垒搜索".to_string())?;
    let work_dir = resolve_quantum_work_dir(app, "carbene_xtb_path")?;
    let _guard = TempDirGuard(work_dir.clone());

    let r_path = work_dir.join("reactant.xyz");
    let p_path = work_dir.join("product.xyz");
    std::fs::write(&r_path, reactant_xyz).map_err(|e| format!("写入 reactant.xyz 失败: {e}"))?;
    std::fs::write(&p_path, product_xyz).map_err(|e| format!("写入 product.xyz 失败: {e}"))?;

    let safe_solvent = solvent
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));

    let path_cache_key = format!(
        "r={:016x}|p={:016x}|{}|chrg={}|uhf={}",
        hash_str_u64(reactant_xyz.trim()),
        hash_str_u64(product_xyz.trim()),
        safe_solvent.unwrap_or("gas"),
        net_charge,
        unpaired
    );
    if let Ok(guard) = xtb_path_cache().lock() {
        if let Some(hit) = guard.get(&path_cache_key) {
            emit_xtb_path_progress(app, "cache_hit", 1, 1, 100, "命中内存 GFN2-xTB 路径缓存，零耗时加载");
            return Ok(XtbPathResult {
                from_cache: true,
                ..hit.clone()
            });
        }
    }
    if let Some(disk_hit) = read_xtb_path_disk_cache(app, &path_cache_key) {
        if let Ok(mut guard) = xtb_path_cache().lock() {
            if guard.len() >= XTB_PATH_CACHE_MAX_ENTRIES {
                guard.clear();
            }
            guard.insert(path_cache_key.clone(), disk_hit.clone());
        }
        emit_xtb_path_progress(app, "cache_hit", 1, 1, 100, "命中本地磁盘 GFN2-xTB 路径缓存，零耗时加载");
        return Ok(disk_hit);
    }

    emit_xtb_path_progress(app, "started", 0, 25, 5, "已启动 GFN2-xTB --path，正在初始化体系波函数…");

    let path_needs_high_etemp = net_charge != 0
        || reactant_xyz.lines().skip(2).any(|line| {
            matches!(
                line.split_whitespace().next().unwrap_or(""),
                "Li" | "Be" | "Na" | "Mg" | "Al" | "K" | "Ca" | "Ti" | "Cr" | "Mn" | "Fe" | "Co"
                    | "Ni" | "Cu" | "Zn" | "Ga" | "Zr" | "Mo" | "Ru" | "Rh" | "Pd" | "Ag" | "Sn"
                    | "Pt" | "Au" | "Hg"
            )
        });

    let n_path_atoms = reactant_xyz
        .lines()
        .next()
        .and_then(|l| l.trim().parse::<usize>().ok())
        .unwrap_or(24);
    let path_threads = resolve_xtb_threads(n_path_atoms, options);
    let path_timeout_secs = options
        .and_then(|o| o.timeout_secs)
        .unwrap_or(XTB_PATH_TIMEOUT_SECS)
        .clamp(10, 300);

    let mut cmd = Command::new(&bin);
    configure_xtb_env_with_threads(&mut cmd, &bin, Some(path_threads));
    cmd.current_dir(&work_dir)
        .arg("reactant.xyz")
        .arg("--path")
        .arg("product.xyz")
        .arg("--norestart")
        .arg("-P")
        .arg(path_threads.to_string())
        .arg("--chrg")
        .arg(net_charge.to_string())
        .arg("--uhf")
        .arg(unpaired.to_string());
    if path_needs_high_etemp {
        cmd.arg("--etemp").arg("500");
    }
    if let Some(sol) = safe_solvent {
        cmd.arg("--alpb").arg(sol);
    }
    cmd.stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 xTB --path 失败: {e}"))?;
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let app_h = app.clone();
    let stdout_task = tokio::spawn(async move {
        let mut lines_out = Vec::new();
        if let Some(out) = stdout_pipe {
            let mut reader = tokio::io::BufReader::new(out).lines();
            let mut opt_step = 0usize;
            while let Ok(Some(line)) = reader.next_line().await {
                let low = line.to_lowercase();
                if low.contains("run") || low.contains("path") || low.contains("push") || low.contains("cycle") {
                    opt_step = opt_step.saturating_add(1);
                    let pct = (12usize + (opt_step * 4).min(76)) as u8;
                    emit_xtb_path_progress(
                        &app_h,
                        "optimizing",
                        opt_step.min(25),
                        25,
                        pct,
                        &format!("GFN2-xTB --path 正在搜索最小能量反应路径（步 #{opt_step}）…"),
                    );
                } else if low.contains("forward") && low.contains("barrier") {
                    emit_xtb_path_progress(&app_h, "converged", 24, 25, 94, "路径收敛，正在提取多帧坐标与能垒…");
                }
                lines_out.push(line);
            }
        }
        lines_out.join("\n")
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = tokio::io::AsyncReadExt::read_to_end(&mut err, &mut buf).await;
        }
        buf
    });

    let status = tokio::select! {
        _ = tokio::time::sleep(Duration::from_secs(path_timeout_secs)) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(format!("xTB --path 能垒搜索超过 {path_timeout_secs} 秒硬超时已中止"));
        }
        res = child.wait() => {
            res.map_err(|e| format!("等待 xTB --path 子进程异常: {e}"))?
        }
    };

    let stdout = stdout_task.await.unwrap_or_default();
    let stderr_bytes = stderr_task.await.unwrap_or_default();
    let stderr = String::from_utf8_lossy(&stderr_bytes);
    if !status.success() {
        let diag = stdout
            .lines()
            .rev()
            .filter(|l| !l.trim().is_empty())
            .take(4)
            .collect::<Vec<_>>()
            .join(" | ");
        return Err(format!("xTB --path 退出码 ({:?}): {} {}", status.code(), diag, stderr.lines().next().unwrap_or("")));
    }

    // Parse "forward  barrier (kcal/mol):" and "reaction energy  (kcal/mol):" from xtb --path output
    let mut barrier_kj: Option<f64> = None;
    let mut rxn_kj: Option<f64> = None;
    for line in stdout.lines() {
        let low = line.to_lowercase();
        if low.contains("forward") && low.contains("barrier") {
            if let Some(val) = line.split_whitespace().filter_map(|t| t.parse::<f64>().ok()).next() {
                barrier_kj = Some((val * 4.184 * 10.0).round() / 10.0);
            }
        } else if low.contains("reaction energy") {
            if let Some(val) = line.split_whitespace().filter_map(|t| t.parse::<f64>().ok()).next() {
                rxn_kj = Some((val * 4.184 * 10.0).round() / 10.0);
            }
        }
    }

    let summary = match (barrier_kj, rxn_kj) {
        (Some(b), Some(r)) => format!("GFN2-xTB --path 完成：粗略活化能垒 ΔG‡ ≈ {b} kJ/mol，反应能 ΔE ≈ {r} kJ/mol"),
        (Some(b), None) => format!("GFN2-xTB --path 完成：粗略活化能垒 ΔG‡ ≈ {b} kJ/mol"),
        _ => "GFN2-xTB --path 已执行，但未解析到明确能垒数值".to_string(),
    };

    // 读取 xTB 生成的多帧路径轨迹 xtbpath_1.xyz / xtbpath.xyz / xtbpath_0.xyz
    let path_xyz_text = ["xtbpath_1.xyz", "xtbpath.xyz", "xtbpath_0.xyz"]
        .iter()
        .map(|name| work_dir.join(name))
        .find(|p| p.is_file())
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|txt| txt.trim().to_string())
        .filter(|txt| !txt.is_empty());

    let parsed_path_points = path_xyz_text
        .as_deref()
        .map(|txt| {
            let mut count = 0usize;
            let lines: Vec<&str> = txt.lines().collect();
            let mut idx = 0usize;
            while idx < lines.len() {
                if let Ok(n) = lines[idx].trim().parse::<usize>() {
                    if n > 0 && idx + 1 + n < lines.len() {
                        count += 1;
                        idx += 2 + n;
                        continue;
                    }
                }
                idx += 1;
            }
            count
        })
        .filter(|&c| c > 0)
        .unwrap_or(25);

    let result = XtbPathResult {
        barrier_kj_mol: barrier_kj,
        reaction_energy_kj_mol: rxn_kj,
        path_points: parsed_path_points,
        engine: "GFN2-xTB --path".to_string(),
        summary,
        path_xyz: path_xyz_text,
        from_cache: false,
    };

    if let Ok(mut guard) = xtb_path_cache().lock() {
        if guard.len() >= XTB_PATH_CACHE_MAX_ENTRIES {
            guard.clear();
        }
        guard.insert(path_cache_key.clone(), result.clone());
    }
    write_xtb_path_disk_cache(app, &path_cache_key, &result);
    emit_xtb_path_progress(app, "done", 25, 25, 100, "GFN2-xTB --path 计算完成，已写入本地缓存");

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn xyz(lines: &[&str]) -> String {
        let mut out = String::new();
        out.push_str(&lines.len().to_string());
        out.push_str("\ntitle\n");
        for l in lines {
            out.push_str(l);
            out.push('\n');
        }
        out
    }

    #[test]
    fn xyz_digest_ignores_precision_within_same_quantization_cell() {
        let a = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 0.9710"]);
        let b = xyz(&["H -0.00000 0.00000 0.00001", "O 0.00000 0.00000 0.9713"]);
        let c = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 1.0200"]);
        assert_eq!(xyz_geometry_digest(&a), xyz_geometry_digest(&b));
        assert_ne!(xyz_geometry_digest(&a), xyz_geometry_digest(&c));
    }

    #[test]
    fn xyz_digest_atom_order_is_part_of_identity() {
        let a = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 0.9700"]);
        let b = xyz(&["O 0.0000 0.0000 0.9700", "H 0.0000 0.0000 0.0000"]);
        assert_ne!(xyz_geometry_digest(&a), xyz_geometry_digest(&b));
    }

    #[test]
    fn geometry_match_tolerates_formatting_but_not_conformer_change() {
        let optimized = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 0.9700"]);
        let same = xyz(&["H 0.00000 0.00000 0.00001", "O 0.00000 0.00000 0.96999"]);
        let shifted = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 1.0200"]);
        let reordered = xyz(&["O 0.0000 0.0000 0.9700", "H 0.0000 0.0000 0.0000"]);
        assert!(xyz_geometries_match(&optimized, &same, 0.02));
        assert!(!xyz_geometries_match(&optimized, &shifted, 0.02));
        assert!(!xyz_geometries_match(&optimized, &reordered, 0.02));
    }

    #[test]
    fn topology_cache_reuse_requires_seed_to_match_cached_result() {
        let optimized = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 0.9700"]);
        let result = XtbResult {
            optimized_coords_3d: vec![],
            partial_charges: vec![],
            fukui_nucleophilic: vec![],
            fukui_electrophilic: vec![],
            total_energy_hartree: None,
            charge_source: ComputeSource::XtbL3,
            optimized_xyz: Some(optimized.clone()),
        };
        let same = xyz(&["H 0.00000 0.00000 0.00001", "O 0.00000 0.00000 0.96999"]);
        let shifted = xyz(&["H 0.0000 0.0000 0.0000", "O 0.0000 0.0000 1.0200"]);
        assert!(cached_xtb_result_matches_seed(&result, &same));
        assert!(!cached_xtb_result_matches_seed(&result, &shifted));
        let without_xyz = XtbResult {
            optimized_xyz: None,
            ..result
        };
        assert!(!cached_xtb_result_matches_seed(&without_xyz, &optimized));
    }
}
