#![allow(dead_code)]
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

static JOB_SEQ: AtomicU64 = AtomicU64::new(1);

/// RAII 临时工作目录：离开作用域（含正常返回、超时、取消或 panic）时自动清理，防止 xTB/ORCA 临时文件泄漏
pub struct ScopedTempDir {
    path: PathBuf,
}

impl ScopedTempDir {
    pub fn new(prefix: &str) -> Result<Self, String> {
        let seq = JOB_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir()
            .join("carbene_jobs")
            .join(format!("{}_{}_{}", prefix, std::process::id(), seq));
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("创建隔离作业目录失败 ({}): {e}", dir.display()))?;
        Ok(Self { path: dir })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for ScopedTempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

/// 统一外部计算引擎作业配置（xtb / orca / obabel / opsin / stout / reaction_t5 共用）
pub struct ExternalJobSpec {
    pub job_name: String,
    pub program: PathBuf,
    pub args: Vec<String>,
    pub envs: Vec<(String, String)>,
    pub cwd: Option<PathBuf>,
    pub stdin_bytes: Option<Vec<u8>>,
    pub timeout: Duration,
    /// 可选：向前端推送实时 stderr/stdout 进度行事件的通道名
    pub stream_event: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExternalJobOutput {
    pub exit_code: Option<i32>,
    pub success: bool,
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExternalJobProgressEvent {
    pub job_name: String,
    pub stream: &'static str,
    pub line: String,
}

/// 统一异步外部进程沙箱执行器：
/// - 强制 `kill_on_drop(true)` 杜绝僵尸进程
/// - 统一超时、外部取消信号 (`oneshot`) 与流式 stderr 进度事件推送
pub async fn run_external_job(
    spec: ExternalJobSpec,
    app: Option<&AppHandle>,
    cancel_rx: Option<oneshot::Receiver<()>>,
) -> Result<ExternalJobOutput, String> {
    let started = Instant::now();
    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args)
        .stdin(if spec.stdin_bytes.is_some() {
            std::process::Stdio::piped()
        } else {
            std::process::Stdio::null()
        })
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);

    if let Some(ref cwd) = spec.cwd {
        cmd.current_dir(cwd);
    }
    for (k, v) in &spec.envs {
        cmd.env(k, v);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动外部引擎 {} 失败: {e}", spec.job_name))?;

    if let Some(input) = spec.stdin_bytes {
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(&input)
                .await
                .map_err(|e| format!("写入 {} stdin 失败: {e}", spec.job_name))?;
            let _ = stdin.shutdown().await;
        }
    }

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = out.read_to_end(&mut buf).await;
        }
        buf
    });

    let app_clone = app.cloned();
    let job_name_clone = spec.job_name.clone();
    let stream_event = spec.stream_event.clone();
    let stderr_task = tokio::spawn(async move {
        let mut collected = Vec::new();
        if let Some(err_pipe) = stderr_pipe {
            let mut reader = BufReader::new(err_pipe);
            let mut line = String::new();
            loop {
                line.clear();
                match reader.read_line(&mut line).await {
                    Ok(0) => break,
                    Ok(_) => {
                        collected.extend_from_slice(line.as_bytes());
                        if let (Some(ref app_h), Some(ref ev)) = (&app_clone, &stream_event) {
                            let trimmed = line.trim();
                            if !trimmed.is_empty() {
                                let _ = app_h.emit(
                                    ev,
                                    ExternalJobProgressEvent {
                                        job_name: job_name_clone.clone(),
                                        stream: "stderr",
                                        line: trimmed.to_string(),
                                    },
                                );
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
        }
        collected
    });

    let timeout_sleep = tokio::time::sleep(spec.timeout);
    tokio::pin!(timeout_sleep);

    let status = match cancel_rx {
        Some(mut rx) => {
            tokio::select! {
                res = child.wait() => {
                    res.map_err(|e| format!("等待 {} 退出失败: {e}", spec.job_name))?
                }
                _ = &mut rx => {
                    let _ = child.kill().await;
                    return Err(format!("作业 {} 已被用户取消或被新任务覆盖", spec.job_name));
                }
                _ = &mut timeout_sleep => {
                    let _ = child.kill().await;
                    return Err(format!("作业 {} 执行超时 ({}s)", spec.job_name, spec.timeout.as_secs()));
                }
            }
        }
        None => {
            tokio::select! {
                res = child.wait() => {
                    res.map_err(|e| format!("等待 {} 退出失败: {e}", spec.job_name))?
                }
                _ = &mut timeout_sleep => {
                    let _ = child.kill().await;
                    return Err(format!("作业 {} 执行超时 ({}s)", spec.job_name, spec.timeout.as_secs()));
                }
            }
        }
    };

    let stdout = stdout_task.await.unwrap_or_default();
    let stderr = stderr_task.await.unwrap_or_default();

    Ok(ExternalJobOutput {
        exit_code: status.code(),
        success: status.success(),
        stdout,
        stderr,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

/// 带缓存的可执行文件版本探测（避免频繁重复拉起子进程）
pub fn probe_binary_version_cached(program: &Path, version_arg: &str) -> Option<String> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, Option<String>>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.get(program) {
            return hit.clone();
        }
    }
    let probed = std::process::Command::new(program)
        .arg(version_arg)
        .output()
        .ok()
        .and_then(|out| {
            let text = if !out.stdout.is_empty() {
                String::from_utf8_lossy(&out.stdout).to_string()
            } else {
                String::from_utf8_lossy(&out.stderr).to_string()
            };
            text.lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(|s| s.chars().take(96).collect())
        });

    if let Ok(mut guard) = cache.lock() {
        guard.insert(program.to_path_buf(), probed.clone());
    }
    probed
}

/// 大体积 .cube 轨道/电子密度二进制缓存（配合 Tauri v2 `tauri::ipc::Response` 零 JSON 拷贝直传前端 ArrayBuffer）
pub struct CubeBlobCache {
    inner: Mutex<CubeBlobStore>,
}

struct CubeBlobStore {
    order: VecDeque<String>,
    blobs: HashMap<String, (String, Vec<u8>)>,
    max_entries: usize,
}

impl Default for CubeBlobCache {
    fn default() -> Self {
        Self {
            inner: Mutex::new(CubeBlobStore {
                order: VecDeque::new(),
                blobs: HashMap::new(),
                max_entries: 8,
            }),
        }
    }
}

impl CubeBlobCache {
    pub fn insert(&self, file_name: String, bytes: Vec<u8>) -> String {
        let id = format!("cube_{}", JOB_SEQ.fetch_add(1, Ordering::Relaxed));
        if let Ok(mut guard) = self.inner.lock() {
            while guard.order.len() >= guard.max_entries {
                if let Some(old_id) = guard.order.pop_front() {
                    guard.blobs.remove(&old_id);
                }
            }
            guard.order.push_back(id.clone());
            guard.blobs.insert(id.clone(), (file_name, bytes));
        }
        id
    }

    pub fn get(&self, blob_id: &str) -> Option<(String, Vec<u8>)> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.blobs.get(blob_id).cloned())
    }
}
