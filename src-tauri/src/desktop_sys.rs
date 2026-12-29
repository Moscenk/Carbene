//! Desktop system integration: autostart, minimize-to-tray, and tray icon menu.

use std::sync::atomic::{AtomicBool, Ordering};

pub struct MinimizeToTrayState(pub AtomicBool);

#[tauri::command]
pub fn get_minimize_to_tray(state: tauri::State<'_, MinimizeToTrayState>) -> bool {
    state.0.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn set_minimize_to_tray(
    state: tauri::State<'_, MinimizeToTrayState>,
    enabled: bool,
) -> Result<bool, String> {
    state.0.store(enabled, Ordering::Relaxed);
    Ok(enabled)
}

#[tauri::command]
pub fn get_autostart_enabled() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let out = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "Carbene",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("查询开机自启失败: {e}"))?;
        Ok(out.status.success())
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").map_err(|e| format!("获取 HOME 失败: {e}"))?;
        Ok(std::path::PathBuf::from(home)
            .join("Library/LaunchAgents/io.carbene.desktop.plist")
            .is_file())
    }
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME").map_err(|e| format!("获取 HOME 失败: {e}"))?;
        Ok(std::path::PathBuf::from(home)
            .join(".config/autostart/carbene.desktop")
            .is_file())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Ok(false)
    }
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("获取程序路径失败: {e}"))?;
            let val = format!("\"{}\"", exe.to_string_lossy());
            let out = std::process::Command::new("reg")
                .args(["add", key, "/v", "Carbene", "/t", "REG_SZ", "/d", &val, "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("写入开机自启失败: {e}"))?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
            Ok(true)
        } else {
            let _ = std::process::Command::new("reg")
                .args(["delete", key, "/v", "Carbene", "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
            Ok(false)
        }
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").map_err(|e| format!("获取 HOME 失败: {e}"))?;
        let dir = std::path::PathBuf::from(home).join("Library/LaunchAgents");
        let plist = dir.join("io.carbene.desktop.plist");
        if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("获取程序路径失败: {e}"))?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let content = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>io.carbene.desktop</string><key>ProgramArguments</key><array><string>{}</string></array><key>RunAtLoad</key><true/></dict></plist>\n",
                exe.to_string_lossy()
            );
            std::fs::write(&plist, content).map_err(|e| e.to_string())?;
            Ok(true)
        } else {
            let _ = std::fs::remove_file(&plist);
            Ok(false)
        }
    }
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME").map_err(|e| format!("获取 HOME 失败: {e}"))?;
        let dir = std::path::PathBuf::from(home).join(".config/autostart");
        let desktop = dir.join("carbene.desktop");
        if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("获取程序路径失败: {e}"))?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=Carbene\nExec=\"{}\"\nX-GNOME-Autostart-enabled=true\n",
                exe.to_string_lossy()
            );
            std::fs::write(&desktop, content).map_err(|e| e.to_string())?;
            Ok(true)
        } else {
            let _ = std::fs::remove_file(&desktop);
            Ok(false)
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        let _ = enabled;
        Ok(false)
    }
}

#[cfg(desktop)]
pub fn init_tray_icon(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::{Emitter, Manager};

    let show_item = MenuItem::with_id(app, "tray_show", "显示 Carbene", true, None::<&str>)?;
    let check_item = MenuItem::with_id(app, "tray_check_update", "检查更新", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "退出 Carbene", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &check_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("carbene-tray")
        .tooltip("Carbene")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => {
                if let Some(w) = app
                    .get_webview_window("main")
                    .or_else(|| app.webview_windows().values().next().cloned())
                {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            "tray_check_update" => {
                if let Some(w) = app
                    .get_webview_window("main")
                    .or_else(|| app.webview_windows().values().next().cloned())
                {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
                let _ = app.emit("carbene://check-update", ());
            }
            "tray_quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(w) = app
                    .get_webview_window("main")
                    .or_else(|| app.webview_windows().values().next().cloned())
                {
                    if w.is_visible().unwrap_or(false) {
                        let _ = w.set_focus();
                    } else {
                        let _ = w.unminimize();
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let _ = builder.build(app)?;
    Ok(())
}
