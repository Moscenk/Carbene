use chem_core::{
    apply_curved_arrows, evaluate_18e_rule, export_acs_svg, ElectronCountReport, export_latex_chemfig, parse_multi_sdf,
    parse_v2000_molfile, recompute_stoich_dag, refresh_l1_overlays, CanvasDocument, ChemGraph,
    CurvedArrowOp, GraphSummary, MechanismResult, SdfBatchRow,
};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::ai_proxy::{fetch_openai_models, stream_openai_chat, AiStreamRequest};
use crate::kb_sqlite::{
    install_tier1_core_kb,
    kb_core_cft as run_kb_core_cft,
    kb_core_electrochemistry as run_kb_core_electrochemistry,
    kb_core_elements as run_kb_core_elements,
    kb_core_ksp as run_kb_core_ksp,
    kb_core_mechanisms as run_kb_core_mechanisms,
    kb_core_meta as run_kb_core_meta,
    kb_core_pka as run_kb_core_pka,
    kb_core_reaction_rules as run_kb_core_reaction_rules,
    kb_core_solvents as run_kb_core_solvents,
    kb_core_spectroscopy as run_kb_core_spectroscopy,
    kb_core_templates as run_kb_core_templates,
    kb_core_thermo_search as run_kb_core_thermo_search,
    kb_sqlite_import_pack as run_kb_sqlite_import,
    kb_sqlite_search as run_kb_sqlite_search,
    kb_sqlite_stats as run_kb_sqlite_stats,
    KbSqliteStats, SqliteSubstanceRow,
};
use serde_json::Value as JsonValue;
use tauri_plugin_dialog::DialogExt;
use crate::dispatcher::ComputeDispatcher;
use crate::job_runner::CubeBlobCache;
use crate::onnx_runner::{inspect_onnx_slot, OnnxSlotStatus};
use crate::sidecar_obabel::{
    check_obabel_status, convert_with_obabel, install_obabel_engine_impl, ObabelStatus,
};
use crate::sidecar_rxn::{
    export_reaction_model_onnx as run_export_onnx,
    download_reaction_model as run_download_reaction_model, install_reaction_deps,
    get_reaction_model_status as inspect_reaction_model_status,
    predict_reaction_offline as run_predict_reaction_offline, ReactionModelStatus,
    ReactionPredictionResult,
};
use crate::sidecar_iupac::{
    check_iupac_sidecar_status, offline_iupac_convert, IupacSidecarResult, IupacSidecarStatus,
};
use crate::sidecar_xtb::{
    check_orca_status, check_xtb_status, run_orca_calculation, run_xtb_calculation,
    download_xtb_binary, run_xtb_freq_and_cube, OrcaEngineStatus, QuantumCubeFreqResult, XtbEngineStatus, XtbResult,
};
use crate::storage::{
    copy_png_bytes_to_clipboard, copy_text_to_os_clipboard,
    enable_portable_mode as activate_portable_mode, get_portable_info as inspect_portable_info,
    import_config_dialog, list_projects_from_db, load_app_config_json, load_project_from_db,
    open_chem_file_dialog, save_app_config_json, save_project_to_db, save_smart_png_dialog,
    list_data_subdir_json as read_data_subdir_json, save_text_dialog, DataJsonFile, OpenedFilePayload, PortableInfo, SavedProjectSummary,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub app_name: String,
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub kernel: String,
}

#[derive(Serialize)]
pub struct AnalyzeGraphResponse {
    pub graph: ChemGraph,
    pub summary: GraphSummary,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineCapabilities {
    pub xtb: XtbEngineStatus,
    pub obabel: ObabelStatus,
    pub onnx: OnnxSlotStatus,
}

#[tauri::command]
pub fn get_runtime_info() -> RuntimeInfo {
    RuntimeInfo {
        app_name: "Carbene".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        kernel: "rust-chem-core".to_string(),
    }
}

#[tauri::command]
pub fn get_engine_capabilities(
    app: AppHandle,
    xtb_path: Option<String>,
    obabel_path: Option<String>,
) -> EngineCapabilities {
    EngineCapabilities {
        xtb: check_xtb_status(&app, xtb_path.as_deref()),
        obabel: check_obabel_status(&app, obabel_path.as_deref()),
        onnx: inspect_onnx_slot(&app),
    }
}

#[tauri::command]
pub fn analyze_graph(mut graph: ChemGraph, perceive_h: bool) -> AnalyzeGraphResponse {
    if perceive_h {
        graph.perceive_implicit_h_and_lone_pairs();
    }
    let summary = refresh_l1_overlays(&mut graph);
    AnalyzeGraphResponse { graph, summary }
}

#[tauri::command]
pub fn run_curved_arrows(
    reactant: ChemGraph,
    arrows: Vec<CurvedArrowOp>,
) -> Result<MechanismResult, String> {
    apply_curved_arrows(&reactant, &arrows).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn evaluate_18e_rule_cmd(
    graph: ChemGraph,
    metal_atom_id: u32,
) -> Option<ElectronCountReport> {
    evaluate_18e_rule(&graph, metal_atom_id)
}

#[tauri::command]
pub fn recompute_canvas_dag(mut doc: CanvasDocument) -> CanvasDocument {
    recompute_stoich_dag(&mut doc);
    doc
}

#[tauri::command]
pub fn export_graph_acs_svg(graph: ChemGraph) -> String {
    export_acs_svg(&graph)
}

#[tauri::command]
pub fn export_graph_chemfig(graph: ChemGraph) -> String {
    export_latex_chemfig(&graph)
}

#[tauri::command]
pub fn parse_molfile_v2000(content: String, id: String) -> Result<(String, ChemGraph), String> {
    parse_v2000_molfile(&content, &id)
}

#[tauri::command]
pub fn parse_sdf_batch(content: String) -> Vec<SdfBatchRow> {
    parse_multi_sdf(&content)
}

#[tauri::command]
pub async fn download_xtb_binary_cmd(
    app: AppHandle,
    mirror_prefix: Option<String>,
) -> Result<crate::sidecar_xtb::XtbEngineStatus, String> {
    download_xtb_binary(&app, mirror_prefix.as_deref()).await
}

#[tauri::command]
pub async fn run_xtb_refine(
    app: AppHandle,
    dispatcher: State<'_, ComputeDispatcher>,
    graph: ChemGraph,
    custom_path: Option<String>,
    xyz_override: Option<String>,
    solvent: Option<String>,
    job_key: Option<String>,
    options: Option<crate::sidecar_xtb::XtbRunOptions>,
) -> Result<XtbResult, String> {
    if let Some(ref key) = job_key {
        let (rev, cancel_rx) = dispatcher.begin_scoped_job(key);
        let res = run_xtb_calculation(
            &app,
            &graph,
            custom_path.as_deref(),
            xyz_override.as_deref(),
            solvent.as_deref(),
            options.as_ref(),
            cancel_rx,
        )
        .await;
        let still_latest = dispatcher.is_scoped_latest(key, rev);
        dispatcher.finish_scoped_job(key, rev);
        let val = res?;
        if !still_latest {
            return Err("计算结果已过期".to_string());
        }
        return Ok(val);
    }
    let (rev, cancel_rx) = dispatcher.begin_l3_job();
    let res = run_xtb_calculation(
        &app,
        &graph,
        custom_path.as_deref(),
        xyz_override.as_deref(),
        solvent.as_deref(),
        options.as_ref(),
        cancel_rx,
    )
    .await?;
    if !dispatcher.is_latest(rev) {
        return Err("计算结果已过期".to_string());
    }
    Ok(res)
}

#[tauri::command]
pub fn cancel_l3_compute(dispatcher: State<'_, ComputeDispatcher>) {
    dispatcher.cancel_active();
}

#[tauri::command]
pub fn cancel_scoped_xtb_compute(dispatcher: State<'_, ComputeDispatcher>, job_key: String) {
    dispatcher.cancel_scoped_job(&job_key);
}

#[tauri::command]
pub fn get_compute_cache_stats_cmd(app: AppHandle) -> crate::sidecar_xtb::ComputeCacheStats {
    crate::sidecar_xtb::get_compute_cache_stats(&app)
}

#[tauri::command]
pub fn clear_compute_cache_cmd(app: AppHandle) -> Result<crate::sidecar_xtb::ComputeCacheStats, String> {
    crate::sidecar_xtb::clear_compute_cache(&app)
}

#[tauri::command]
pub fn get_compute_hardware_info_cmd() -> crate::sidecar_xtb::ComputeHardwareInfo {
    crate::sidecar_xtb::get_compute_hardware_info()
}

#[tauri::command]
pub fn set_hardware_accel_cmd(enabled: bool) -> crate::sidecar_xtb::ComputeHardwareInfo {
    crate::sidecar_rxn::set_onnx_hardware_accel(enabled);
    crate::sidecar_xtb::get_compute_hardware_info()
}

#[tauri::command]
pub async fn obabel_convert(
    app: AppHandle,
    content: String,
    from_ext: String,
    to_ext: String,
    custom_path: Option<String>,
) -> Result<String, String> {
    convert_with_obabel(
        &app,
        content.as_bytes(),
        &from_ext,
        &to_ext,
        custom_path.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn install_obabel_engine(
    app: AppHandle,
    custom_path: Option<String>,
    mirror_prefix: Option<String>,
) -> Result<ObabelStatus, String> {
    install_obabel_engine_impl(&app, custom_path.as_deref(), mirror_prefix.as_deref()).await
}

#[tauri::command]
pub fn copy_png_to_clipboard(png_base64: String) -> Result<(), String> {
    copy_png_bytes_to_clipboard(&png_base64)
}

#[tauri::command]
pub fn copy_text_to_clipboard(text: String) -> Result<(), String> {
    copy_text_to_os_clipboard(&text)
}

#[tauri::command]
pub async fn save_text_file(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    content: String,
) -> Result<Option<String>, String> {
    save_text_dialog(&app, default_name, filter_name, extensions, content).await
}

#[tauri::command]
pub fn write_text_file_to_path_cmd(path: String, content: String) -> Result<String, String> {
    crate::storage::write_text_file_to_path(&path, &content)
}

#[tauri::command]
pub async fn pick_folder_cmd(app: AppHandle) -> Result<Option<String>, String> {
    crate::storage::pick_folder_dialog(&app).await
}

#[tauri::command]
pub async fn save_smart_png_file(
    app: AppHandle,
    default_name: String,
    png_base64: String,
    graph_json: String,
) -> Result<Option<String>, String> {
    save_smart_png_dialog(&app, default_name, png_base64, graph_json).await
}

#[tauri::command]
pub async fn open_chem_file(app: AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    open_chem_file_dialog(&app).await
}

#[tauri::command]
pub fn read_chem_file_by_path(file_path: String) -> Result<OpenedFilePayload, String> {
    let path_buf = std::path::PathBuf::from(&file_path);
    if !path_buf.is_file() {
        return Err(format!("文件不存在: {file_path}"));
    }
    let file_name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let extension = path_buf
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let bytes = std::fs::read(&path_buf).map_err(|e| format!("读取文件失败: {e}"))?;
    let text = String::from_utf8_lossy(&bytes).to_string();
    Ok(OpenedFilePayload {
        file_name,
        extension,
        text_content: Some(text),
        smart_graph_json: None,
        file_path: Some(file_path),
    })
}

#[tauri::command]
pub fn take_launch_chem_file(
    pending: tauri::State<'_, crate::PendingLaunchFile>,
) -> Option<String> {
    pending.0.lock().ok().and_then(|mut g| g.take())
}

#[tauri::command]
pub fn db_save_project(
    app: AppHandle,
    id: String,
    title: String,
    doc_json: String,
    node_count: i64,
    edge_count: i64,
) -> Result<(), String> {
    save_project_to_db(&app, &id, &title, &doc_json, node_count, edge_count)
}

#[tauri::command]
pub fn db_list_projects(app: AppHandle) -> Result<Vec<SavedProjectSummary>, String> {
    list_projects_from_db(&app)
}

#[tauri::command]
pub fn db_load_project(app: AppHandle, id: String) -> Result<String, String> {
    load_project_from_db(&app, &id)
}

#[tauri::command]
pub async fn ai_stream_chat(app: AppHandle, request: AiStreamRequest) -> Result<(), String> {
    stream_openai_chat(app, request).await
}

#[tauri::command]
pub async fn ai_fetch_models(base_url: String, api_key: String) -> Result<Vec<String>, String> {
    fetch_openai_models(base_url, api_key).await
}

#[tauri::command]
pub fn get_portable_info(app: AppHandle) -> Result<PortableInfo, String> {
    inspect_portable_info(&app)
}

#[tauri::command]
pub fn enable_portable_mode(app: AppHandle) -> Result<PortableInfo, String> {
    activate_portable_mode(&app)
}

#[tauri::command]
pub fn load_app_config(app: AppHandle) -> Result<Option<String>, String> {
    load_app_config_json(&app)
}

#[tauri::command]
pub fn save_app_config(app: AppHandle, config_json: String) -> Result<String, String> {
    save_app_config_json(&app, &config_json)
}

#[tauri::command]
pub fn load_favorites_backup(app: AppHandle) -> Result<Option<String>, String> {
    crate::storage::load_favorites_backup_json(&app)
}

#[tauri::command]
pub fn save_favorites_backup(app: AppHandle, favorites_json: String) -> Result<String, String> {
    crate::storage::save_favorites_backup_json(&app, &favorites_json)
}

#[tauri::command]
pub async fn import_config_file(app: AppHandle) -> Result<Option<String>, String> {
    import_config_dialog(&app).await
}

#[tauri::command]
pub fn get_reaction_model_status(
    app: AppHandle,
    custom_model_dir: Option<String>,
    custom_python: Option<String>,
) -> Result<ReactionModelStatus, String> {
    inspect_reaction_model_status(&app, custom_model_dir.as_deref(), custom_python.as_deref())
}

#[tauri::command]
pub async fn install_reaction_deps_cmd(
    app: AppHandle,
    custom_model_dir: Option<String>,
    custom_python: Option<String>,
    pip_mirror: Option<String>,
) -> Result<crate::sidecar_rxn::ReactionModelStatus, String> {
    install_reaction_deps(
        &app,
        custom_model_dir.as_deref(),
        custom_python.as_deref(),
        pip_mirror.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn download_int8_model(
    app: AppHandle,
    custom_model_dir: Option<String>,
    mirror_prefix: Option<String>,
) -> Result<String, String> {
    crate::sidecar_rxn::download_int8_model(
        &app,
        custom_model_dir.as_deref(),
        mirror_prefix.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn export_reaction_model_onnx(
    app: AppHandle,
    custom_model_dir: Option<String>,
    custom_python: Option<String>,
) -> Result<String, String> {
    run_export_onnx(
        &app,
        custom_model_dir.as_deref(),
        custom_python.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn download_reaction_model(
    app: AppHandle,
    custom_model_dir: Option<String>,
    custom_python: Option<String>,
    hf_endpoint: Option<String>,
) -> Result<ReactionModelStatus, String> {
    run_download_reaction_model(
        &app,
        custom_model_dir.as_deref(),
        custom_python.as_deref(),
        hf_endpoint.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn predict_reaction_offline(
    app: AppHandle,
    reactant_smiles: String,
    reagent_smiles: String,
    top_k: Option<usize>,
    custom_model_dir: Option<String>,
    custom_python: Option<String>,
) -> Result<ReactionPredictionResult, String> {
    run_predict_reaction_offline(
        &app,
        &reactant_smiles,
        &reagent_smiles,
        top_k.unwrap_or(5),
        custom_model_dir.as_deref(),
        custom_python.as_deref(),
    )
    .await
}

#[tauri::command]
pub fn get_orca_status(app: AppHandle, custom_path: Option<String>) -> OrcaEngineStatus {
    check_orca_status(&app, custom_path.as_deref())
}

const CUBE_BINARY_IPC_THRESHOLD: usize = 256 * 1024;

fn offload_large_cube_to_binary_ipc(cache: &CubeBlobCache, res: &mut QuantumCubeFreqResult) {
    if let Some(ref content) = res.cube_content {
        let size = content.len();
        res.cube_size_bytes = Some(size);
        if size > CUBE_BINARY_IPC_THRESHOLD {
            let name = res
                .cube_file_name
                .clone()
                .unwrap_or_else(|| "orbital.cube".to_string());
            let blob_id = cache.insert(name, content.as_bytes().to_vec());
            res.cube_blob_id = Some(blob_id);
            res.cube_content = None;
        }
    }
}

#[tauri::command]
pub fn fetch_cube_blob(
    cache: State<'_, CubeBlobCache>,
    blob_id: String,
) -> Result<tauri::ipc::Response, String> {
    let (_name, bytes) = cache
        .get(&blob_id)
        .ok_or_else(|| format!("未找到或已过期的 .cube 二进制缓存: {blob_id}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn run_xtb_freq_cube(
    app: AppHandle,
    dispatcher: State<'_, ComputeDispatcher>,
    cube_cache: State<'_, CubeBlobCache>,
    graph: ChemGraph,
    custom_path: Option<String>,
    xyz_override: Option<String>,
) -> Result<QuantumCubeFreqResult, String> {
    let (rev, cancel_rx) = dispatcher.begin_l3_job();
    let mut res = run_xtb_freq_and_cube(
        &app,
        &graph,
        custom_path.as_deref(),
        xyz_override.as_deref(),
        cancel_rx,
    )
    .await?;
    if !dispatcher.is_latest(rev) {
        return Err("计算结果已过期".to_string());
    }
    offload_large_cube_to_binary_ipc(&cube_cache, &mut res);
    Ok(res)
}

#[tauri::command]
pub async fn run_orca_job(
    app: AppHandle,
    dispatcher: State<'_, ComputeDispatcher>,
    cube_cache: State<'_, CubeBlobCache>,
    graph: ChemGraph,
    method_line: Option<String>,
    custom_path: Option<String>,
    xyz_override: Option<String>,
) -> Result<QuantumCubeFreqResult, String> {
    let (rev, cancel_rx) = dispatcher.begin_l3_job();
    let mut res = run_orca_calculation(
        &app,
        &graph,
        method_line.as_deref(),
        custom_path.as_deref(),
        xyz_override.as_deref(),
        cancel_rx,
    )
    .await?;
    if !dispatcher.is_latest(rev) {
        return Err("计算结果已过期".to_string());
    }
    offload_large_cube_to_binary_ipc(&cube_cache, &mut res);
    Ok(res)
}

#[tauri::command]
pub fn get_iupac_sidecar_status(app: AppHandle) -> IupacSidecarStatus {
    check_iupac_sidecar_status(&app)
}

#[tauri::command]
pub async fn convert_iupac_offline(
    app: AppHandle,
    mode: String,
    input: String,
) -> Result<IupacSidecarResult, String> {
    offline_iupac_convert(&app, &mode, &input).await
}

#[tauri::command]
pub fn list_data_subdir_json(app: AppHandle, subdir: String) -> Result<Vec<DataJsonFile>, String> {
    read_data_subdir_json(&app, &subdir)
}

#[tauri::command]
pub fn kb_sqlite_stats(app: AppHandle) -> Result<KbSqliteStats, String> {
    run_kb_sqlite_stats(&app)
}

#[tauri::command]
pub fn kb_sqlite_search(
    app: AppHandle,
    query: String,
    category: Option<String>,
    limit: Option<u32>,
    tier_mode: Option<String>,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    run_kb_sqlite_search(&app, &query, category, limit, tier_mode)
}

#[tauri::command]
pub fn kb_sqlite_import_pack(app: AppHandle, entries_json: String) -> Result<usize, String> {
    run_kb_sqlite_import(&app, &entries_json)
}

#[tauri::command]
pub async fn kb_sqlite_install_tier1(
    app: AppHandle,
    local_path: Option<String>,
    mirror_prefix: Option<String>,
) -> Result<KbSqliteStats, String> {
    install_tier1_core_kb(&app, local_path, mirror_prefix).await
}

#[tauri::command]
pub async fn kb_sqlite_pick_and_install_tier1(app: AppHandle) -> Result<KbSqliteStats, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Carbene Tier 1 核心离线库", &["zip", "sqlite"])
        .pick_file(move |path| {
            let _ = tx.send(path);
        });
    let chosen = rx
        .await
        .map_err(|_| "已取消选择 Tier 1 离线库文件".to_string())?;
    let file_path = chosen
        .ok_or_else(|| "未选择任何文件".to_string())?
        .into_path()
        .map_err(|e| format!("无法解析所选文件路径: {e}"))?;
    install_tier1_core_kb(&app, Some(file_path.to_string_lossy().to_string()), None).await
}

#[tauri::command]
pub fn kb_core_meta(app: AppHandle) -> Result<Vec<JsonValue>, String> {
    run_kb_core_meta(&app)
}

#[tauri::command]
pub fn kb_core_thermo_search(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_thermo_search(&app, &query, limit)
}

#[tauri::command]
pub fn kb_core_elements(app: AppHandle) -> Result<Vec<JsonValue>, String> {
    run_kb_core_elements(&app)
}

#[tauri::command]
pub fn kb_core_electrochemistry(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_electrochemistry(&app, &query, limit)
}

#[tauri::command]
pub fn kb_core_ksp(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_ksp(&app, &query, limit)
}

#[tauri::command]
pub fn kb_core_pka(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_pka(&app, &query, limit)
}

#[tauri::command]
pub fn kb_core_reaction_rules(
    app: AppHandle,
    category: Option<String>,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_reaction_rules(&app, category.as_deref(), &query, limit)
}

#[tauri::command]
pub fn kb_core_mechanisms(app: AppHandle, query: String) -> Result<Vec<JsonValue>, String> {
    run_kb_core_mechanisms(&app, &query)
}

#[tauri::command]
pub fn kb_core_templates(
    app: AppHandle,
    category: Option<String>,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_templates(&app, category.as_deref(), &query, limit)
}

#[tauri::command]
pub fn kb_core_solvents(app: AppHandle, query: String) -> Result<Vec<JsonValue>, String> {
    run_kb_core_solvents(&app, &query)
}

#[tauri::command]
pub fn kb_core_spectroscopy(
    app: AppHandle,
    technique: Option<String>,
    query: String,
) -> Result<Vec<JsonValue>, String> {
    run_kb_core_spectroscopy(&app, technique.as_deref(), &query)
}

#[tauri::command]
pub fn kb_core_cft(app: AppHandle, kind: Option<String>) -> Result<Vec<JsonValue>, String> {
    run_kb_core_cft(&app, kind.as_deref())
}

// === 新增纯 Rust chem-core RDKit 级扩展 Tauri 命令（兼容 v0.4.0）===

#[derive(serde::Serialize)]
pub struct ChemConformerResponse {
    pub graph: chem_core::ChemGraph,
    pub report: chem_core::Conformer3DReport,
}

#[tauri::command]
pub fn chem_parse_smiles(
    smiles: String,
    id: Option<String>,
    auto_layout_2d: Option<bool>,
) -> Result<(chem_core::ChemGraph, chem_core::GraphSummary), String> {
    let mut graph = chem_core::parse_smiles(&smiles, id.unwrap_or_else(|| "mol".to_string()))?;
    if auto_layout_2d.unwrap_or(true) {
        chem_core::generate_2d_coords(&mut graph);
    }
    let summary = chem_core::refresh_l1_overlays(&mut graph);
    Ok((graph, summary))
}

#[tauri::command]
pub fn chem_to_canonical_smiles(graph: chem_core::ChemGraph) -> String {
    chem_core::to_canonical_smiles(&graph)
}

#[tauri::command]
pub fn chem_extended_descriptors(
    graph: chem_core::ChemGraph,
) -> chem_core::ExtendedDescriptors {
    let topo = chem_core::MolTopology::from_graph(&graph);
    let rings = chem_core::perceive_rings_and_aromaticity(&graph, &topo);
    chem_core::compute_extended_descriptors(&graph, &topo, &rings)
}

#[tauri::command]
pub fn chem_assign_cip(graph: chem_core::ChemGraph) -> chem_core::CipReport {
    let topo = chem_core::MolTopology::from_graph(&graph);
    chem_core::assign_cip_labels(&graph, &topo)
}

#[tauri::command]
pub fn chem_smarts_match(graph: chem_core::ChemGraph, smarts: String) -> Result<bool, String> {
    chem_core::smarts_match(&graph, &smarts)
}

#[tauri::command]
pub fn chem_detect_functional_groups(
    graph: chem_core::ChemGraph,
) -> Vec<chem_core::FunctionalGroupHit> {
    chem_core::detect_functional_groups(&graph)
}

#[tauri::command]
pub fn chem_canonicalize_tautomer(
    graph: chem_core::ChemGraph,
) -> chem_core::TautomerResult {
    chem_core::canonicalize_tautomer(&graph, 32)
}

#[tauri::command]
pub fn chem_generate_3d_conformer(
    mut graph: chem_core::ChemGraph,
    max_iters: Option<usize>,
) -> ChemConformerResponse {
    let report = chem_core::generate_3d_conformer(&mut graph, max_iters.unwrap_or(150));
    ChemConformerResponse { graph, report }
}

#[tauri::command]
pub fn chem_predict_spectroscopy(
    graph: chem_core::ChemGraph,
) -> chem_core::SpectroscopyPrediction {
    chem_core::predict_spectroscopy(&graph)
}

#[tauri::command]
pub fn chem_parse_cdxml(cdxml: String, id: Option<String>) -> Result<chem_core::ChemGraph, String> {
    chem_core::parse_cdxml(&cdxml, id.unwrap_or_else(|| "cdxml_mol".to_string()))
}

#[tauri::command]
pub fn chem_export_cdxml(graph: chem_core::ChemGraph) -> String {
    chem_core::export_cdxml(&graph)
}

#[tauri::command]
pub fn chem_parse_molfile_v3000(
    content: String,
    id: Option<String>,
) -> Result<chem_core::ChemGraph, String> {
    chem_core::parse_v3000_molfile(&content, id.unwrap_or_else(|| "v3000_mol".to_string()))
}

// === 3D->2D 投影、五大构象互转、论文排版、一站式工作站与 56 万库离线 ECFP4 检索 Tauri 命令 ===

#[tauri::command]
pub fn chem_project_3d_to_2d(
    graph: chem_core::ChemGraph,
    rx_deg: f64,
    ry_deg: f64,
    rz_deg: f64,
) -> chem_core::Projection2DReport {
    chem_core::project_3d_to_2d_with_wedges(&graph, rx_deg, ry_deg, rz_deg)
}

#[tauri::command]
pub fn chem_convert_projection(
    graph: chem_core::ChemGraph,
    kind: chem_core::ProjectionKind,
    front_atom_id: Option<u32>,
    back_atom_id: Option<u32>,
) -> Result<chem_core::Projection2DReport, String> {
    let focus = match (front_atom_id, back_atom_id) {
        (Some(f), Some(b)) => Some((f, b)),
        _ => None,
    };
    chem_core::convert_projection(&graph, kind, focus)
}

#[tauri::command]
pub fn chem_expand_superatom(abbr: String) -> Result<chem_core::ChemGraph, String> {
    chem_core::expand_superatom(&abbr)
}

#[tauri::command]
pub fn chem_detect_contractible_groups(
    graph: chem_core::ChemGraph,
) -> Vec<chem_core::ContractibleGroupHit> {
    chem_core::detect_contractible_groups(&graph)
}

#[tauri::command]
pub fn chem_detect_contractible_groups_v2(
    graph: chem_core::ChemGraph,
    opts: chem_core::SuperatomContractOptions,
) -> chem_core::SuperatomContractReport {
    chem_core::detect_contractible_groups_v2(&graph, &opts)
}

#[tauri::command]
pub fn chem_synthesize_inorganic_smiles(formula: String) -> Option<String> {
    chem_core::synthesize_inorganic_smiles(&formula)
}

#[tauri::command]
pub fn chem_export_latex_chemnum(
    figure_pdf_path: String,
    compound_keys: Vec<(String, f64, f64)>,
    caption: String,
    label: String,
) -> String {
    chem_core::export_latex_chemnum(&figure_pdf_path, &compound_keys, &caption, &label)
}

#[tauri::command]
pub fn chem_export_clipboard_svg(graph: chem_core::ChemGraph) -> Result<String, String> {
    chem_core::export_clipboard_svg_bundle(&graph)
}

#[tauri::command]
pub fn chem_parse_clipboard_svg(svg: String) -> Result<chem_core::ChemGraph, String> {
    chem_core::parse_clipboard_svg_bundle(&svg)
}

#[tauri::command]
pub fn chem_analyze_workstation(
    mut graph: chem_core::ChemGraph,
) -> chem_core::WorkstationAnalysis {
    chem_core::analyze_molecule_workstation(&mut graph)
}

#[tauri::command]
pub fn kb_sqlite_similarity_search(
    app: AppHandle,
    query_smiles: String,
    min_tanimoto: Option<f64>,
    top_k: Option<usize>,
) -> Result<Vec<crate::kb_fp_index::SimilaritySearchHit>, String> {
    crate::kb_fp_index::run_kb_similarity_search(
        &app,
        &query_smiles,
        min_tanimoto.unwrap_or(0.45),
        top_k.unwrap_or(30),
    )
}


#[tauri::command]
pub async fn run_xtb_reaction_path(
    app: AppHandle,
    reactant_xyz: String,
    product_xyz: String,
    net_charge: i32,
    unpaired: u32,
    solvent: Option<String>,
    custom_path: Option<String>,
    options: Option<crate::sidecar_xtb::XtbRunOptions>,
) -> Result<crate::sidecar_xtb::XtbPathResult, String> {
    crate::sidecar_xtb::run_xtb_path(
        &app,
        &reactant_xyz,
        &product_xyz,
        net_charge,
        unpaired,
        solvent.as_deref(),
        custom_path.as_deref(),
        options.as_ref(),
    )
    .await
}

#[tauri::command]
pub fn evaluate_mixture_reactivity_cmd(
    graphs: Vec<chem_core::ChemGraph>,
    solvent: String,
    temp_k: f64,
) -> chem_core::MixtureReactivityReport {
    let refs: Vec<&chem_core::ChemGraph> = graphs.iter().collect();
    chem_core::evaluate_mixture_reactivity(&refs, &solvent, temp_k)
}

#[tauri::command]
pub fn chem_enumerate_fukui_candidates(
    reactants: Vec<chem_core::ChemGraph>,
    fukui_minus: Vec<Vec<f64>>,
    fukui_plus: Vec<Vec<f64>>,
    max_candidates: Option<usize>,
) -> Vec<chem_core::FukuiReactionCandidate> {
    chem_core::enumerate_fukui_candidates(
        &reactants,
        &fukui_minus,
        &fukui_plus,
        max_candidates.unwrap_or(6),
    )
}

#[tauri::command]
pub fn chem_build_aligned_complex_xyz(
    reactant_supergraph: chem_core::ChemGraph,
    product_supergraph: chem_core::ChemGraph,
    nu_atom_id: u32,
    el_atom_id: u32,
) -> Result<chem_core::AlignedComplexXyz, String> {
    chem_core::build_aligned_reaction_complex_xyz(
        &reactant_supergraph,
        &product_supergraph,
        nu_atom_id,
        el_atom_id,
    )
}

#[tauri::command]
pub fn save_user_override(
    app: AppHandle,
    key: String,
    custom_name_zh: String,
    custom_name_en: Option<String>,
) -> Result<(), String> {
    crate::kb_sqlite::save_user_override_db(&app, &key, &custom_name_zh, custom_name_en.as_deref())
}

#[tauri::command]
pub fn load_user_overrides(app: AppHandle) -> Result<Vec<crate::kb_sqlite::UserOverrideRow>, String> {
    crate::kb_sqlite::load_user_overrides_db(&app)
}

#[tauri::command]
pub fn delete_user_override(app: AppHandle, key: String) -> Result<(), String> {
    crate::kb_sqlite::delete_user_override_db(&app, &key)
}

#[tauri::command]
pub fn solve_inorganic_equilibrium(
    app: AppHandle,
    req: crate::inorganic_gem::InorganicEquilibriumRequest,
) -> Result<crate::inorganic_gem::InorganicEquilibriumResult, String> {
    crate::inorganic_gem::solve_inorganic_equilibrium_cmd_impl(&app, &req)
}

#[tauri::command]
pub fn sweep_inorganic_equilibrium(
    app: AppHandle,
    request: crate::inorganic_gem::InorganicSweepRequest,
) -> Result<crate::inorganic_gem::InorganicSweepResult, String> {
    crate::inorganic_gem::sweep_inorganic_equilibrium_app(&app, &request)
}

#[tauri::command]
pub fn get_graphedit_model_status(
    app: AppHandle,
    custom_dir: Option<String>,
) -> crate::sidecar_graphedit::GraphEditModelStatus {
    crate::sidecar_graphedit::get_graphedit_model_status(&app, custom_dir.as_deref())
}

#[tauri::command]
pub async fn download_graphedit_model(
    app: AppHandle,
    custom_dir: Option<String>,
    mirror_prefix: Option<String>,
    local_path: Option<String>,
) -> Result<crate::sidecar_graphedit::GraphEditModelStatus, String> {
    crate::sidecar_graphedit::download_graphedit_model_impl(
        &app,
        custom_dir.as_deref(),
        mirror_prefix.as_deref(),
        local_path.as_deref(),
    )
    .await
}

#[tauri::command]
pub fn predict_graphedit_offline(
    app: AppHandle,
    reactants: Vec<chem_core::ChemGraph>,
    top_k: Option<usize>,
    custom_dir: Option<String>,
) -> Result<crate::sidecar_graphedit::GraphEditPredictionResult, String> {
    crate::sidecar_graphedit::predict_graphedit_offline_impl(
        &app,
        &reactants,
        top_k.unwrap_or(5),
        custom_dir.as_deref(),
    )
}

#[tauri::command]
pub fn get_onnx_suite_status(app: AppHandle) -> crate::sidecar_onnx_suite::OnnxSuiteStatus {
    crate::sidecar_onnx_suite::get_onnx_suite_status(&app)
}

#[tauri::command]
pub fn predict_retroedit_offline(
    app: AppHandle,
    smiles: String,
    top_k: Option<usize>,
) -> Result<crate::sidecar_onnx_suite::RetroEditPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_retroedit_offline_impl(&app, &smiles, top_k.unwrap_or(5))
}

#[tauri::command]
pub fn predict_physchem_offline(
    app: AppHandle,
    smiles: String,
) -> Result<crate::sidecar_onnx_suite::PhyschemPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_physchem_offline_impl(&app, &smiles)
}

#[tauri::command]
pub fn predict_spectra_offline(
    app: AppHandle,
    smiles: String,
) -> Result<crate::sidecar_onnx_suite::SpectraPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_spectra_offline_impl(&app, &smiles)
}

#[tauri::command]
pub fn predict_reactivity_offline(
    app: AppHandle,
    smiles: String,
) -> Result<crate::sidecar_onnx_suite::ReactivityPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_reactivity_offline_impl(&app, &smiles)
}

#[tauri::command]
pub fn predict_barrier_offline(
    app: AppHandle,
    smiles: String,
) -> Result<crate::sidecar_onnx_suite::BarrierPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_barrier_offline_impl(&app, &smiles)
}

#[tauri::command]
pub fn predict_suite_model_offline(
    app: AppHandle,
    model_key: String,
    smiles: String,
) -> Result<crate::sidecar_onnx_suite::SpecializedPredictionResult, String> {
    crate::sidecar_onnx_suite::predict_suite_model_offline_impl(&app, &model_key, &smiles)
}

#[tauri::command]
pub async fn download_onnx_suite_model(
    app: AppHandle,
    model_key: String,
    mirror_mode: Option<String>,
    mirror_urls: Option<Vec<String>>,
) -> Result<crate::sidecar_onnx_suite::OnnxSuiteStatus, String> {
    crate::sidecar_onnx_suite::download_onnx_suite_model_impl(
        &app,
        &model_key,
        mirror_mode.as_deref(),
        mirror_urls.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn download_onnx_suite_tier(
    app: AppHandle,
    tier: String,
    mirror_mode: Option<String>,
    mirror_urls: Option<Vec<String>>,
) -> Result<crate::sidecar_onnx_suite::OnnxSuiteStatus, String> {
    crate::sidecar_onnx_suite::download_onnx_suite_tier_impl(
        &app,
        &tier,
        mirror_mode.as_deref(),
        mirror_urls.as_deref(),
    )
    .await
}

#[tauri::command]
pub fn save_crash_autosave(
    app: AppHandle,
    snapshot_json: String,
    max_count: Option<usize>,
) -> Result<String, String> {
    crate::storage::save_crash_autosave_json(&app, &snapshot_json, max_count)
}

#[tauri::command]
pub fn load_crash_autosave(app: AppHandle) -> Result<Option<String>, String> {
    crate::storage::load_crash_autosave_json(&app)
}

#[tauri::command]
pub fn clear_crash_autosave(app: AppHandle) -> Result<(), String> {
    crate::storage::clear_crash_autosave_file(&app)
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle, subdir: Option<String>) -> Result<String, String> {
    crate::storage::open_data_dir_in_os(&app, subdir.as_deref())
}

#[tauri::command]
pub async fn check_app_update() -> Result<crate::sidecar_onnx_suite::AppUpdateInfo, String> {
    crate::sidecar_onnx_suite::check_app_update_impl().await
}

#[tauri::command]
pub async fn download_and_apply_update(
    app: AppHandle,
    download_url: String,
    mirror_mode: Option<String>,
    mirror_urls: Option<Vec<String>>,
) -> Result<String, String> {
    crate::sidecar_onnx_suite::download_and_apply_update_impl(
        Some(&app),
        &download_url,
        mirror_mode.as_deref(),
        mirror_urls.as_deref(),
    )
    .await
}

#[tauri::command]
pub fn set_network_proxy(
    mode: String,
    url: String,
) -> crate::sidecar_onnx_suite::NetworkProxyStatus {
    crate::sidecar_onnx_suite::set_network_proxy_config(&mode, &url)
}

#[tauri::command]
pub fn get_network_proxy() -> crate::sidecar_onnx_suite::NetworkProxyStatus {
    crate::sidecar_onnx_suite::get_network_proxy_status()
}

#[tauri::command]
pub async fn submit_reaction_feedback(payload_json: String) -> Result<String, String> {
    if payload_json.len() > 524_288 {
        return Err("反馈内容超过 512 KB 上限".to_string());
    }
    let client = crate::sidecar_onnx_suite::apply_network_proxy(
        reqwest::Client::builder().timeout(std::time::Duration::from_secs(25)),
    )
    .build()
    .map_err(|e| format!("创建网络客户端失败：{e}"))?;
    let resp = client
        .post("https://carbene.pages.dev/api/feedback")
        .header("Content-Type", "application/json")
        .header("User-Agent", "Carbene-Desktop")
        .body(payload_json)
        .send()
        .await
        .map_err(|e| format!("网络提交失败：{e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if status.is_success() {
        Ok(text)
    } else {
        Err(format!("服务端返回 HTTP {}: {}", status.as_u16(), text.chars().take(240).collect::<String>()))
    }
}

#[tauri::command]
pub fn chem_generate_graph_reactions(
    req: chem_core::GraphRxnRequest,
) -> Vec<chem_core::GraphRxnCandidate> {
    chem_core::generate_generic_graph_reactions(&req)
}

#[tauri::command]
pub fn chem_generate_iupac_name(graph: chem_core::ChemGraph) -> chem_core::IupacNameResult {
    chem_core::generate_iupac_name(&graph)
}

#[tauri::command]
pub fn chem_estimate_physchem(graph: chem_core::ChemGraph) -> chem_core::PhyschemEstimateResult {
    chem_core::estimate_physchem(&graph)
}

#[tauri::command]
pub fn chem_solve_eht_orbitals(graph: chem_core::ChemGraph) -> Result<chem_core::EhtMoReport, String> {
    chem_core::solve_eht_orbitals(&graph)
}

#[tauri::command]
pub fn chem_compute_eht_mo_cube(
    graph: chem_core::ChemGraph,
    orbital_index: usize,
    grid_n: usize,
) -> Result<String, String> {
    let grid = chem_core::compute_eht_mo_grid(&graph, orbital_index, grid_n)?;
    Ok(chem_core::format_mo_grid_as_cube(&grid))
}

#[tauri::command]
pub fn chem_solve_reaction_kinetics_ode(
    req: chem_core::KineticsOdeRequest,
) -> chem_core::KineticsOdeResult {
    chem_core::solve_reaction_kinetics_ode(&req)
}

#[tauri::command]
pub fn chem_compute_condition_selectivity_map(
    req: chem_core::ConditionMapRequest,
) -> chem_core::ConditionMapResult {
    chem_core::compute_condition_selectivity_map(&req)
}

#[tauri::command]
pub fn chem_analyze_delocalized_pi_core(
    graph: chem_core::ChemGraph,
) -> chem_core::DelocalizedPiCoreReport {
    chem_core::analyze_delocalized_pi_core(&graph)
}

#[tauri::command]
pub fn chem_run_reaction_engine_v2(
    app: AppHandle,
    req: chem_core::EngineReactionRequest,
) -> chem_core::EngineReactionReport {
    let mut pipeline = chem_core::ReactionEnginePipeline::default();
    if let Some(model_path) = crate::sidecar_onnx_suite::resolve_barrier_model_path(&app) {
        pipeline.add_scorer(Box::new(crate::sidecar_onnx_suite::OnnxBarrierScorer::new(
            model_path,
        )));
    }
    pipeline.run(&req)
}

#[tauri::command]
pub fn chem_analyze_bimolecular_fmo(
    graph_a: chem_core::ChemGraph,
    graph_b: chem_core::ChemGraph,
) -> Result<chem_core::BimolecularFmoReport, String> {
    chem_core::analyze_bimolecular_fmo(&graph_a, &graph_b)
}

#[tauri::command]
pub fn chem_run_adcr_explore(
    req: chem_core::AdcrExploreRequest,
) -> chem_core::AdcrExploreResult {
    chem_core::run_adcr_explore(&req)
}

#[tauri::command]
pub fn chem_classify_mixture(
    req: chem_core::MixtureClassifyRequest,
) -> chem_core::MixtureClassifyReport {
    chem_core::classify_mixture_pool(&req)
}

#[tauri::command]
pub fn chem_query_standard_potentials(query: String) -> Vec<chem_core::StandardPotentialEntry> {
    chem_core::query_standard_potentials(&query)
}

#[tauri::command]
pub fn chem_predict_redox_cell(
    ox_query: String,
    red_query: String,
    ph: f64,
    temp_k: f64,
) -> Option<chem_core::RedoxCellPrediction> {
    chem_core::predict_redox_cell(&ox_query, &red_query, ph, temp_k)
}

#[tauri::command]
pub fn chem_evaluate_ghs_hazards(
    reactants: Vec<chem_core::ChemGraph>,
    solvent: String,
) -> Vec<chem_core::GhsHazardHit> {
    chem_core::evaluate_ghs_hazards(&reactants, &solvent)
}

#[tauri::command]
pub fn chem_query_ksp_table(query: String) -> Vec<chem_core::KspEntry> {
    chem_core::query_ksp_table(&query)
}

#[tauri::command]
pub fn chem_query_pka_anchors(query: String) -> Vec<chem_core::PkaAnchorEntry> {
    chem_core::query_pka_anchors(&query)
}

#[tauri::command]
pub fn force_close_main_window(app: AppHandle) -> Result<(), String> {
    let _ = crate::storage::clear_crash_autosave_file(&app);
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(window) = app
            .get_webview_window("main")
            .or_else(|| app.webview_windows().values().next().cloned())
        {
            let _ = window.destroy();
        }
    }
    Ok(())
}
