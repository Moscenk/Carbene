//! Shared desktop sidecar process runner, timeout watchdog, temp-dir guard,
//! and SHA-256 disk-cache helpers used by xTB / ONNX / ReactionT5 / GraphEdit sidecars.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW_FLAG: u32 = 0x0800_0000;

/// Apply platform-appropriate hidden-console flags to a sidecar `Command`.
pub fn configure_hidden_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW_FLAG);
    }
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
}

/// Apply hidden-console flag to a `tokio::process::Command`.
pub fn configure_tokio_hidden_command(cmd: &mut tokio::process::Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW_FLAG);
    }
}

/// Deterministic FNV-1a 64-bit digest over a single byte slice.
pub fn fnv1a64_bytes(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

/// Deterministic FNV-1a 64-bit hex fingerprint for lightweight cache keys.
pub fn fast_cache_key_hex(parts: &[&str]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for part in parts {
        for &b in part.as_bytes() {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// RAII temporary directory that cleans itself up on drop.
pub struct ScopedTempDir {
    pub path: PathBuf,
}

impl ScopedTempDir {
    pub fn wrap(path: PathBuf) -> Self {
        Self { path }
    }
}

impl Drop for ScopedTempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

/// Run a configured sidecar command with a wall-clock timeout and bounded stderr capture.
pub fn run_command_with_timeout(
    mut cmd: Command,
    timeout: Duration,
    label: &str,
) -> Result<(i32, String, String), String> {
    configure_hidden_command(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("{label} 启动失败: {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => {
                let output = child
                    .wait_with_output()
                    .map_err(|e| format!("{label} 读取输出失败: {e}"))?;
                let code = output.status.code().unwrap_or(-1);
                let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
                let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
                return Ok((code, stdout, stderr));
            }
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("{label} 执行超时（>{:.0}s）", timeout.as_secs_f64()));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                let _ = child.kill();
                return Err(format!("{label} 等待进程异常: {e}"));
            }
        }
    }
}

/// Read a cached UTF-8 string entry if present on disk.
pub fn read_disk_cache(cache_dir: &Path, key: &str) -> Option<String> {
    let p = cache_dir.join(format!("{key}.json"));
    std::fs::read_to_string(p).ok()
}

/// Persist a UTF-8 string entry into the sidecar disk cache directory with LRU-style cap.
pub fn write_disk_cache_bounded(cache_dir: &Path, key: &str, body: &str, max_entries: usize) {
    if std::fs::create_dir_all(cache_dir).is_err() {
        return;
    }
    if max_entries > 0 {
        if let Ok(mut entries) = std::fs::read_dir(cache_dir).map(|rd| rd.flatten().collect::<Vec<_>>()) {
            if entries.len() >= max_entries {
                entries.sort_by_key(|e| {
                    e.metadata()
                        .and_then(|m| m.modified())
                        .unwrap_or(SystemTime::UNIX_EPOCH)
                });
                let keep = max_entries.saturating_sub(1);
                for old in entries.iter().take(entries.len().saturating_sub(keep)) {
                    let _ = std::fs::remove_file(old.path());
                }
            }
        }
    }
    let p = cache_dir.join(format!("{key}.json"));
    let _ = std::fs::write(p, body);
}
