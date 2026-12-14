mod ai_proxy;
mod commands;
mod dispatcher;
mod job_runner;
mod kb_sqlite;
mod onnx_runner;
mod sidecar_iupac;
mod sidecar_obabel;
mod sidecar_rxn;
mod sidecar_xtb;
mod storage;

use dispatcher::ComputeDispatcher;
use job_runner::CubeBlobCache;
#[cfg(desktop)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 便携模式探测：若 exe 同级存在 portable.flag 或 data/ 目录，提前把 WebView2 缓存重定向至 data/webview2
    storage::configure_portable_webview_env();

    let mut builder = tauri::Builder::default();

    // 桌面端单实例防双开（须在最前注册，二次启动时直接唤醒已有窗口并退出新进程，避免 WebView2 锁文件冲突）
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().values().next().cloned())
            {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(ComputeDispatcher::default())
        .manage(CubeBlobCache::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_info,
            commands::get_engine_capabilities,
            commands::analyze_graph,
            commands::run_curved_arrows,
            commands::evaluate_18e_rule_cmd,
            commands::recompute_canvas_dag,
            commands::export_graph_acs_svg,
            commands::export_graph_chemfig,
            commands::parse_molfile_v2000,
            commands::parse_sdf_batch,
            commands::download_xtb_binary_cmd,
            commands::run_xtb_refine,
            commands::cancel_l3_compute,
            commands::obabel_convert,
            commands::copy_png_to_clipboard,
            commands::copy_text_to_clipboard,
            commands::save_text_file,
            commands::save_smart_png_file,
            commands::open_chem_file,
            commands::db_save_project,
            commands::db_list_projects,
            commands::db_load_project,
            commands::ai_stream_chat,
            commands::ai_fetch_models,
            commands::get_portable_info,
            commands::enable_portable_mode,
            commands::load_app_config,
            commands::save_app_config,
            commands::import_config_file,
            commands::get_reaction_model_status,
            commands::install_reaction_deps_cmd,
            commands::download_reaction_model,
            commands::export_reaction_model_onnx,
            commands::download_int8_model,
            commands::predict_reaction_offline,
            commands::get_orca_status,
            commands::run_xtb_freq_cube,
            commands::run_orca_job,
            commands::fetch_cube_blob,
            commands::get_iupac_sidecar_status,
            commands::convert_iupac_offline,
            commands::list_data_subdir_json,
            commands::kb_sqlite_stats,
            commands::kb_sqlite_search,
            commands::kb_sqlite_import_pack,
            commands::kb_sqlite_install_tier1,
            commands::kb_sqlite_pick_and_install_tier1,
            commands::kb_core_meta,
            commands::kb_core_thermo_search,
            commands::kb_core_elements,
            commands::kb_core_electrochemistry,
            commands::kb_core_ksp,
            commands::kb_core_pka,
            commands::kb_core_reaction_rules,
            commands::kb_core_mechanisms,
            commands::kb_core_templates,
            commands::kb_core_solvents,
            commands::kb_core_spectroscopy,
            commands::kb_core_cft,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Carbene");
}
