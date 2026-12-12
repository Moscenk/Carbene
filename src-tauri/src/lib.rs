mod ai_proxy;
mod commands;
mod dispatcher;
mod onnx_runner;
mod sidecar_obabel;
mod sidecar_xtb;
mod storage;

use dispatcher::ComputeDispatcher;
#[cfg(desktop)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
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
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_info,
            commands::get_engine_capabilities,
            commands::analyze_graph,
            commands::run_curved_arrows,
            commands::recompute_canvas_dag,
            commands::export_graph_acs_svg,
            commands::export_graph_chemfig,
            commands::parse_molfile_v2000,
            commands::parse_sdf_batch,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Carbene");
}
