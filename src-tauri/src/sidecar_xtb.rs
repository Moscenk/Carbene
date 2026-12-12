use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use chem_core::{export_xyz, ChemGraph, ComputeSource};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::process::Command;
use tokio::sync::oneshot;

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
}

/// 临时目录 RAII 守卫：无论计算成功、超时或崩溃，退出作用域必定清理临时目录
struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// 优先定位 Tauri 随包内置的 binaries/xtb，其次回退到本机 PATH 中的 xtb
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

    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("binaries").join(bin_name);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    if let Ok(exe_dir) = std::env::current_exe().and_then(|p| {
        p.parent()
            .map(|d| d.to_path_buf())
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "no parent"))
    }) {
        let candidate = exe_dir.join(bin_name);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    // 回退检查 PATH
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
        if line.contains("Fukui") && line.contains("f(+)") {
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

/// 在隔离临时目录中异步执行 GFN2-xTB（支持过期 revision 强杀与 25s 超时保护）
pub async fn run_xtb_calculation(
    app: &AppHandle,
    graph: &ChemGraph,
    custom_path: Option<&str>,
    mut cancel_rx: oneshot::Receiver<()>,
) -> Result<XtbResult, String> {
    let bin = resolve_xtb_binary(app, custom_path)
        .ok_or_else(|| "未检测到 xtb 可执行文件，请在设置中指定 xtb 路径或随包内置".to_string())?;

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let work_dir = std::env::temp_dir().join(format!("carbene_xtb_{stamp}"));
    std::fs::create_dir_all(&work_dir).map_err(|e| format!("创建临时计算目录失败: {e}"))?;
    let _guard = TempDirGuard(work_dir.clone());

    let input_xyz = work_dir.join("input.xyz");
    std::fs::write(&input_xyz, export_xyz(graph, &graph.id))
        .map_err(|e| format!("写入 XYZ 失败: {e}"))?;

    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let unpaired: u32 = graph.atoms.iter().map(|a| a.radical_electrons as u32).sum();

    let mut cmd = Command::new(&bin);
    cmd.current_dir(&work_dir)
        .arg("input.xyz")
        .arg("--opt")
        .arg("normal")
        .arg("--vfukui")
        .arg("--chrg")
        .arg(net_charge.to_string())
        .arg("--uhf")
        .arg(unpaired.to_string())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 xTB 子进程失败: {e}"))?;

    // 提前取出 stdout/stderr 管道并发读取，避免管道缓冲区满死锁，同时允许 select! 中安全调用 child.kill()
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
            return Err("计算已因画布新编辑自动取消".to_string());
        }
        _ = tokio::time::sleep(Duration::from_secs(25)) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("xTB 计算超过 25 秒已自动中止".to_string());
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
            "xTB 返回非零退出码 ({:?}): {}",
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

    let partial_charges = parse_charges_file(&work_dir.join("charges"));
    let stdout_str = String::from_utf8_lossy(&stdout_bytes);
    let (fukui_nucleophilic, fukui_electrophilic, total_energy_hartree) =
        parse_vfukui_stdout(&stdout_str, graph.atoms.len());

    Ok(XtbResult {
        optimized_coords_3d,
        partial_charges,
        fukui_nucleophilic,
        fukui_electrophilic,
        total_energy_hartree,
        charge_source: ComputeSource::XtbL3,
    })
}
