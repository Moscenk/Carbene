//! Headless persistent JSON-Lines CLI for Carbene's native Rust engines.
//! Bridges Node-based `benchmarks/fuzzer/run_ts_bench.ts` directly to Rust
//! (`inorganic_gem`, NASA9 / aqueous equilibrium) without launching Tauri GUI.

use std::io::{self, BufRead, Write};
use std::path::PathBuf;

use carbene_lib::inorganic_gem::{solve_equilibrium_at_path, InorganicEquilibriumRequest};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Deserialize)]
struct CliRequest {
    #[serde(default)]
    id: String,
    cmd: String,
    #[serde(default)]
    db_path: Option<String>,
    #[serde(default)]
    req: Option<Value>,
}

#[derive(Debug, Serialize)]
struct CliResponse {
    id: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn handle_request(line: &str, default_db: &PathBuf) -> (bool, CliResponse) {
    let parsed: Result<CliRequest, _> = serde_json::from_str(line);
    let req = match parsed {
        Ok(r) => r,
        Err(e) => {
            return (
                false,
                CliResponse {
                    id: String::new(),
                    ok: false,
                    result: None,
                    error: Some(format!("invalid_json: {e}")),
                },
            );
        }
    };

    match req.cmd.as_str() {
        "quit" | "exit" => (
            true,
            CliResponse {
                id: req.id,
                ok: true,
                result: Some(serde_json::json!({ "bye": true })),
                error: None,
            },
        ),
        "ping" => (
            false,
            CliResponse {
                id: req.id,
                ok: true,
                result: Some(serde_json::json!({
                    "version": env!("CARGO_PKG_VERSION"),
                    "engines": ["inorganic_gem"],
                    "db_exists": default_db.exists(),
                })),
                error: None,
            },
        ),
        "solve_inorganic_gem" => {
            let db_path = req
                .db_path
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| default_db.clone());
            let gem_req: Result<InorganicEquilibriumRequest, _> = match req.req {
                Some(v) => serde_json::from_value(v),
                None => Err(serde::de::Error::custom("missing 'req' payload")),
            };
            match gem_req {
                Ok(g) => match solve_equilibrium_at_path(&db_path, &g) {
                    Ok(res) => (
                        false,
                        CliResponse {
                            id: req.id,
                            ok: true,
                            result: serde_json::to_value(res).ok(),
                            error: None,
                        },
                    ),
                    Err(e) => (
                        false,
                        CliResponse {
                            id: req.id,
                            ok: false,
                            result: None,
                            error: Some(e),
                        },
                    ),
                },
                Err(e) => (
                    false,
                    CliResponse {
                        id: req.id,
                        ok: false,
                        result: None,
                        error: Some(format!("bad_gem_request: {e}")),
                    },
                ),
            }
        }
        other => (
            false,
            CliResponse {
                id: req.id,
                ok: false,
                result: None,
                error: Some(format!("unknown_cmd: {other}")),
            },
        ),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut default_db = PathBuf::from("carbene_core.sqlite");
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--kb-path" && i + 1 < args.len() {
            default_db = PathBuf::from(&args[i + 1]);
            i += 2;
        } else {
            i += 1;
        }
    }

    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());

    for line_res in stdin.lock().lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (should_exit, resp) = handle_request(trimmed, &default_db);
        if let Ok(json_line) = serde_json::to_string(&resp) {
            let _ = writeln!(out, "{json_line}");
            let _ = out.flush();
        }
        if should_exit {
            break;
        }
    }
}
