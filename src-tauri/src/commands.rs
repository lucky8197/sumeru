use crate::models::{ToolEntry, ToolType};
use crate::store;
use std::process::Command;

pub struct AppState;

fn parse_kind(s: &str) -> ToolType {
    match s {
        "file" => ToolType::File, "url" => ToolType::Url,
        "command" => ToolType::Command, "snippet" => ToolType::Snippet,
        _ => ToolType::App,
    }
}

#[tauri::command]
pub fn list_tools() -> Vec<ToolEntry> { store::load_tools() }

#[tauri::command]
pub fn save_all_tools(tools: Vec<ToolEntry>) -> Result<(), String> {
    store::save_tools(&tools).map_err(|e| e.to_string())
}


pub fn launch_entry(entry: &ToolEntry) -> Result<(), String> {
    if entry.kind == ToolType::Snippet { return Ok(()); }
    // CREATE_NO_WINDOW 防止 GUI 子进程闪黑框；.lnk/.url 交给 ShellExecute，以正确处理工作目录与参数。
    let ext = std::path::Path::new(&entry.target).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if matches!(entry.kind, ToolType::App | ToolType::File) && matches!(ext.as_str(), "lnk" | "url" | "exe" | "com" | "msi" | "bat" | "cmd" | "appref-ms") {
            if ext != "lnk" && ext != "url" {
                let mut cmd = Command::new(&entry.target);
                if let Some(a) = &entry.args { cmd.arg(a); }
                if matches!(ext.as_str(), "bat" | "cmd") { cmd.creation_flags(CREATE_NO_WINDOW); }
                cmd.spawn().map_err(|e| e.to_string())?;
                return Ok(());
            }
            use windows::core::PCWSTR;
            use windows::Win32::UI::Shell::ShellExecuteW;
            use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
            let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
            let verb = wide("open");
            let file = wide(&entry.target);
            let params = wide(entry.args.as_deref().unwrap_or(""));
            let h = unsafe { ShellExecuteW(None, PCWSTR(verb.as_ptr()), PCWSTR(file.as_ptr()), PCWSTR(params.as_ptr()), PCWSTR::null(), SW_SHOWNORMAL) };
            if h.0 as isize <= 32 { return Err(format!("ShellExecuteW failed: {}", h.0 as isize)); }
            return Ok(());
        }
        let (program, cmd_args) = entry.launch_spec();
        Command::new(program).args(cmd_args).creation_flags(CREATE_NO_WINDOW).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let (program, cmd_args) = entry.launch_spec();
        Command::new(program).args(cmd_args).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[tauri::command]
pub fn launch_tool(mgr: tauri::State<'_, crate::clipstore::ClipManager>, name: String, kind: String, target: String, args: Option<String>) -> Result<(), String> {
    let entry = ToolEntry {
        id: String::new(), name, kind: parse_kind(&kind), target, args,
        alias: vec![], pinyin: None, pinyin_initials: None, group: None, hotkey: None,
        use_count: 0, last_used: None, created_at: 0, enabled: true, confirm_before_run: false,
    };
    if entry.kind == ToolType::Snippet {
        // 文本片段：写入剪贴板并标记为内部写入，不进入/不置顶剪贴板历史。
        return crate::clipstore::copy_text_to_clipboard(mgr.inner(), &entry.target);
    }
    launch_entry(&entry)
}

/// 优先按规范名匹配工具快捷键，其次按插件原始字符串匹配。
pub fn launch_by_hotkey_event(app: &tauri::AppHandle, canonical: &str, raw: &str) {
    use tauri::Manager;
    let tools = store::load_tools();
    let found = tools.iter().find(|t| {
        t.hotkey.as_deref().map(|h| {
            crate::hotkeys::parse_accel(h).map(|p| p.canonical().eq_ignore_ascii_case(canonical)).unwrap_or(false)
                || h.eq_ignore_ascii_case(raw)
        }).unwrap_or(false)
    });
    if let Some(entry) = found {
        if entry.kind == ToolType::Snippet {
            let mgr = app.state::<crate::clipstore::ClipManager>();
            let _ = crate::clipstore::copy_text_to_clipboard(mgr.inner(), &entry.target);
        } else {
            let _ = launch_entry(entry);
        }
    }
}
#[tauri::command]
pub fn hide_window(window: tauri::Window) { let _ = window.hide(); }

use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
#[tauri::command]
pub fn register_hotkey(app: tauri::AppHandle, accelerator: String) -> Result<(), String> {
    // 先做规范化（大小写/空格容错）；允许 F1-F24 等单键，仅保留 Esc 给面板关闭。
    let parsed = crate::hotkeys::parse_accel(&accelerator).ok_or_else(|| "无法识别的快捷键格式".to_string())?;
    let canonical = parsed.canonical();
    if canonical == "Esc" { return Err("Esc 固定用于关闭面板，请换一个组合".into()); }
    let plugin_str = crate::hotkeys::plugin_accel(&canonical);
    let sc = plugin_str.parse::<Shortcut>().map_err(|_| "不支持的快捷键".to_string())?;
    app.global_shortcut().register(sc).map_err(|e| {
        let msg = e.to_string();
        if msg.contains("already registered") { format!("快捷键 {} 已被其他程序占用", canonical) } else { format!("无法注册快捷键 {}：{}", canonical, msg) }
    })
}
#[tauri::command]
pub fn unregister_hotkey(app: tauri::AppHandle, accelerator: String) {
    let plugin_str = crate::hotkeys::parse_accel(&accelerator).map(|p| crate::hotkeys::plugin_accel(&p.canonical())).unwrap_or_else(|| accelerator.clone());
    if let Ok(sc) = plugin_str.parse::<Shortcut>() { let _ = app.global_shortcut().unregister(sc); }
}

/// 返回面板热键注册状态，便于诊断冲突
#[tauri::command]
pub fn hotkey_status() -> serde_json::Value {
    serde_json::json!({ "show": crate::active_panel_key(), "escape": true })
}

/// 将工具/剪贴板导出的 JSON 文本写入用户通过保存对话框选择的文件。
#[tauri::command]
pub fn write_export_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| format!("写入失败：{}", e))
}

#[tauri::command]
pub fn read_export_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("读取失败：{}", e))
}
