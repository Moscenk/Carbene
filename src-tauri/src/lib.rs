mod ai_proxy;
mod commands;
mod desktop_sys;
mod dispatcher;
pub mod inorganic_gem;
mod job_runner;
mod kb_fp_index;
pub mod kb_sqlite;
mod onnx_runner;
mod sidecar_core;
mod sidecar_graphedit;
mod sidecar_iupac;
mod sidecar_obabel;
mod sidecar_onnx_suite;
mod sidecar_rxn;
mod sidecar_xtb;
mod storage;

use dispatcher::ComputeDispatcher;
use job_runner::CubeBlobCache;
#[cfg(desktop)]
use tauri::{Emitter, Manager};

pub struct PendingLaunchFile(pub std::sync::Mutex<Option<String>>);

fn find_chem_file_arg<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for arg in args {
        let s = arg.as_ref().trim();
        let lower = s.to_lowercase();
        if (lower.ends_with(".r2c")
            || lower.ends_with(".chemdoc")
            || lower.ends_with(".cdxml")
            || lower.ends_with(".mol")
            || lower.ends_with(".sdf"))
            && std::path::Path::new(s).is_file()
        {
            return Some(s.to_string());
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    storage::configure_portable_webview_env();

    let launch_file = find_chem_file_arg(std::env::args().skip(1));
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().values().next().cloned())
            {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            if let Some(fp) = find_chem_file_arg(args.iter().skip(1)) {
                let _ = app.emit("carbene://open-file", fp);
            }
        }));
    }

    builder = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(PendingLaunchFile(std::sync::Mutex::new(launch_file)))
        .manage(ComputeDispatcher::default())
        .manage(CubeBlobCache::default())
        .manage(desktop_sys::MinimizeToTrayState(std::sync::atomic::AtomicBool::new(false)))
        .setup(|app| {
            #[cfg(desktop)]
            {
                let _ = desktop_sys::init_tray_icon(app);
            }
            Ok(())
        });

    #[cfg(desktop)]
    {
        builder = builder.on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let minimize = window
                    .state::<desktop_sys::MinimizeToTrayState>()
                    .0
                    .load(std::sync::atomic::Ordering::Relaxed);
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        });
    }

    builder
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
            commands::cancel_scoped_xtb_compute,
            commands::get_compute_cache_stats_cmd,
            commands::clear_compute_cache_cmd,
            commands::get_compute_hardware_info_cmd,
            commands::set_hardware_accel_cmd,
            commands::obabel_convert,
            commands::install_obabel_engine,
            commands::copy_png_to_clipboard,
            commands::copy_text_to_clipboard,
            commands::save_text_file,
            commands::write_text_file_to_path_cmd,
            commands::pick_folder_cmd,
            commands::save_smart_png_file,
            commands::open_chem_file,
            commands::read_chem_file_by_path,
            commands::take_launch_chem_file,
            commands::db_save_project,
            commands::db_list_projects,
            commands::db_load_project,
            commands::ai_stream_chat,
            commands::ai_fetch_models,
            commands::get_portable_info,
            commands::enable_portable_mode,
            commands::load_app_config,
            commands::save_app_config,
            commands::load_favorites_backup,
            commands::save_favorites_backup,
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
            commands::chem_parse_smiles,
            commands::chem_to_canonical_smiles,
            commands::chem_extended_descriptors,
            commands::chem_assign_cip,
            commands::chem_smarts_match,
            commands::chem_detect_functional_groups,
            commands::chem_canonicalize_tautomer,
            commands::chem_generate_3d_conformer,
            commands::chem_predict_spectroscopy,
            commands::chem_parse_cdxml,
            commands::chem_export_cdxml,
            commands::chem_parse_molfile_v3000,
            commands::chem_project_3d_to_2d,
            commands::chem_convert_projection,
            commands::chem_expand_superatom,
            commands::chem_detect_contractible_groups,
            commands::chem_detect_contractible_groups_v2,
            commands::chem_synthesize_inorganic_smiles,
            commands::chem_export_latex_chemnum,
            commands::chem_export_clipboard_svg,
            commands::chem_parse_clipboard_svg,
            commands::chem_analyze_workstation,
            commands::kb_sqlite_similarity_search,
            commands::save_user_override,
            commands::load_user_overrides,
            commands::delete_user_override,
            commands::run_xtb_reaction_path,
            commands::evaluate_mixture_reactivity_cmd,
            commands::chem_enumerate_fukui_candidates,
            commands::chem_generate_graph_reactions,
            commands::chem_generate_iupac_name,
            commands::chem_estimate_physchem,
            commands::chem_solve_eht_orbitals,
            commands::chem_compute_eht_mo_cube,
            commands::chem_solve_reaction_kinetics_ode,
            commands::chem_compute_condition_selectivity_map,
            commands::chem_analyze_delocalized_pi_core,
            commands::chem_analyze_bimolecular_fmo,
            commands::chem_run_reaction_engine_v2,
            commands::chem_run_adcr_explore,
            commands::chem_classify_mixture,
            commands::chem_query_standard_potentials,
            commands::chem_predict_redox_cell,
            commands::chem_evaluate_ghs_hazards,
            commands::chem_query_ksp_table,
            commands::chem_query_pka_anchors,
            commands::chem_build_aligned_complex_xyz,
            commands::solve_inorganic_equilibrium,
            commands::sweep_inorganic_equilibrium,
            commands::get_graphedit_model_status,
            commands::download_graphedit_model,
            commands::predict_graphedit_offline,
            commands::get_onnx_suite_status,
            commands::predict_retroedit_offline,
            commands::predict_physchem_offline,
            commands::predict_spectra_offline,
            commands::predict_reactivity_offline,
            commands::predict_barrier_offline,
            commands::predict_suite_model_offline,
            commands::download_onnx_suite_model,
            commands::download_onnx_suite_tier,
            commands::check_app_update,
            commands::download_and_apply_update,
            desktop_sys::get_autostart_enabled,
            desktop_sys::set_autostart_enabled,
            desktop_sys::get_minimize_to_tray,
            desktop_sys::set_minimize_to_tray,
            commands::save_crash_autosave,
            commands::load_crash_autosave,
            commands::clear_crash_autosave,
            commands::open_data_dir,
            commands::set_network_proxy,
            commands::get_network_proxy,
            commands::submit_reaction_feedback,
            commands::force_close_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Carbene");
}
