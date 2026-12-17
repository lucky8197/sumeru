mod clipstore;
mod commands;
mod hotkeys;
mod models;
mod ownerfind;
mod shell;
mod store;

use tauri::{Emitter, Manager};
use tauri::tray::{TrayIconBuilder, TrayIconEvent, MouseButton, MouseButtonState};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState, Shortcut};

/// 面板唤起键候选：按顺序注册第一个未被占用的。
/// 不使用 Alt+Space：它是 Windows 窗口系统菜单键，注册可能“成功”但真实按键会被系统优先接管。
pub const PANEL_KEYS: &[&str] = &["Ctrl+Alt+Space", "Ctrl+Shift+Space", "Ctrl+Alt+Q", "Alt+Q", "Alt+D"];
static ACTIVE_PANEL_KEY: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

pub fn active_panel_key() -> String {
    ACTIVE_PANEL_KEY.lock().map(|g| g.clone()).unwrap_or_default()
}

pub fn set_active_panel_key(key: String) {
    if let Ok(mut g) = ACTIVE_PANEL_KEY.lock() { *g = key; }
}

#[cfg(test)]
mod tests {
    use super::models::{ToolEntry, ToolType};
    fn entry(kind: ToolType, target: &str) -> ToolEntry {
        ToolEntry { id: "1".into(), name: "t".into(), kind, target: target.into(),
            args: None, alias: vec![], pinyin: None, pinyin_initials: None,
            group: None, hotkey: None, use_count: 0, last_used: None,
            created_at: 0, enabled: true, confirm_before_run: false }
    }
    #[test]
    fn spec_app_keeps_target() {
        let (p, a) = entry(ToolType::App, "notepad.exe").launch_spec();
        assert_eq!(p, "notepad.exe"); assert!(a.is_empty());
    }
    #[test]
    fn spec_snippet_passthrough() {
        let (p, a) = entry(ToolType::Snippet, "hello").launch_spec();
        assert_eq!(p, ""); assert_eq!(a, vec!["hello"]);
    }
    #[test]
    fn json_camel_case() {
        let s = serde_json::to_string(&entry(ToolType::App, "x.exe")).unwrap();
        assert!(s.contains("\"useCount\"")); assert!(s.contains("\"createdAt\""));
    }
}

/// 圆角由 CSS border-radius + 透明窗口自身完成抗锯齿绘制。
/// Windows 11 额外请求 DWM 原生圆角以保持系统级一致；Windows 10 下不再用 SetWindowRgn 裁剪，
/// 因为 GDI 区域是非抗锯齿且与 CSS 半径/半像素舍入不一致，会在四角留下残留黑边和锯齿。
#[cfg(windows)]
fn apply_window_rounding(hwnd_raw: *mut std::ffi::c_void) {
    use windows::Win32::Foundation::HWND;
    if hwnd_raw.is_null() { return; }
    let hwnd = HWND(hwnd_raw as _);
    let pref = 2i32; // DWMWCP_ROUND
    unsafe {
        let _ = windows::Win32::Graphics::Dwm::DwmSetWindowAttribute(
            hwnd,
            windows::Win32::Graphics::Dwm::DWMWA_WINDOW_CORNER_PREFERENCE,
            &pref as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

#[cfg(not(windows))]
fn apply_window_rounding(_hwnd_raw: *mut std::ffi::c_void) {}

fn toggle_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_visible().unwrap_or(false) { let _ = win.hide(); }
        else { let _ = win.show(); let _ = win.set_focus(); let _ = win.emit("sumeru://open", ()); }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 单实例插件已拦截重复启动，这里只负责唤起已有窗口。
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
                let _ = app.emit("sumeru://open", ());
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, shortcut, event| {
                if event.state() != ShortcutState::Pressed { return; }
                let key = shortcut.to_string();
                let canonical = hotkeys::canonical_event_key(&key).unwrap_or_else(|| key.clone());
                if canonical == "Esc" {
                    if let Some(win) = app.get_webview_window("main") { let _ = win.hide(); }
                    return;
                }
                let active = active_panel_key();
                if !active.is_empty() && active.eq_ignore_ascii_case(&canonical) {
                    toggle_window(app);
                } else {
                    commands::launch_by_hotkey_event(app, &canonical, &key);
                }
            })
            .build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::AppState)
        .manage(clipstore::ClipManager::new())
        .manage(ownerfind::OwnerWatcher::new())
        .invoke_handler(tauri::generate_handler![
            commands::list_tools, commands::save_all_tools,
            commands::launch_tool, commands::hide_window, commands::write_export_file, commands::read_export_file,
            commands::register_hotkey, commands::unregister_hotkey, commands::hotkey_status,
            clipstore::clipboard_list, clipstore::clipboard_delete,
            clipstore::clipboard_toggle_pin, clipstore::clipboard_write_image, clipstore::clipboard_seed_legacy, clipstore::clipboard_preview_image, clipstore::clipboard_detail, clipstore::clipboard_write_rich, clipstore::clipboard_paste_text, clipstore::clipboard_write_text,
            shell::resolve_dropped_paths,
            hotkeys::probe_hotkeys, hotkeys::set_panel_hotkey,
            ownerfind::owner_watch_start, ownerfind::owner_watch_start_auto, ownerfind::owner_watch_status, ownerfind::owner_watch_cancel,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close(); let _ = window.hide();
            }
        })
        .setup(|app| {
            // 托盘：左键切换面板，右键菜单进入热键体检或退出。
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.ico"))
                .expect("built-in tray icon");
            let app_handle = app.handle().clone();
            let toggle_item = MenuItem::with_id(app, "tray_toggle", "打开 / 隐藏面板", true, None::<&str>)?;
            let hotkeys_item = MenuItem::with_id(app, "tray_hotkeys", "热键体检与设置…", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "tray_quit", "退出 Sumeru", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&toggle_item, &hotkeys_item, &sep, &quit_item])?;
            let _tray = TrayIconBuilder::new()
                .icon(icon)
                .tooltip("须弥 Sumeru · 左键唤起面板，右键打开菜单")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "tray_toggle" => toggle_window(app),
                    "tray_hotkeys" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show(); let _ = win.set_focus();
                            let _ = app.emit("sumeru://open-tab", "hotkeys");
                        }
                    }
                    "tray_quit" => {
                        // 退出前先释放全局热键，否则下次启动会注册失败。
                        if let Some(win) = app.get_webview_window("main") { let _ = win.hide(); }
                        let _ = app.global_shortcut().unregister_all();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(move |_tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        toggle_window(&app_handle);
                    }
                })
                .build(app)?;

            if let Some(win) = app.get_webview_window("main") { if let Ok(hwnd) = win.hwnd() { apply_window_rounding(hwnd.0); } }
            hotkeys::init_panel_hotkey(app.handle());
            clipstore::start_monitor(app.handle().clone(), app.state::<clipstore::ClipManager>().inner().clone());
            for tool in store::load_tools() {
                if let Some(hk) = tool.hotkey {
                    if let Ok(sc) = hk.parse::<Shortcut>() { let _ = app.global_shortcut().register(sc); }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Sumeru");
}
