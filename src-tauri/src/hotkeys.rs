//! 全局热键诊断与面板唤起键设置。
//! Windows 只提供 RegisterHotKey 的占用探测，不公开已有热键的属主进程；
//! 这里能可靠区分：须弥自占 / Windows 系统保留 / 被其他程序占用 / 空闲，以及系统可能优先接管的风险提示。
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyProbe {
    pub key: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub advisory: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Accel {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub vk: u32,
    pub name: String,
}

impl Accel {
    pub fn has_modifier(&self) -> bool { self.ctrl || self.alt || self.shift || self.win }
    pub fn canonical(&self) -> String {
        let mut out: Vec<&str> = Vec::new();
        if self.ctrl { out.push("Ctrl"); }
        if self.alt { out.push("Alt"); }
        if self.shift { out.push("Shift"); }
        if self.win { out.push("Win"); }
        out.push(&self.name);
        out.join("+")
    }
    pub fn win_mods(&self) -> u32 {
        let mut m = 0u32;
        if self.ctrl { m |= win::MOD_CONTROL; }
        if self.alt { m |= win::MOD_ALT; }
        if self.shift { m |= win::MOD_SHIFT; }
        if self.win { m |= win::MOD_WIN; }
        m
    }
}

#[cfg(windows)]
mod win {
    pub const MOD_ALT: u32 = 0x0001;
    pub const MOD_CONTROL: u32 = 0x0002;
    pub const MOD_SHIFT: u32 = 0x0004;
    pub const MOD_WIN: u32 = 0x0008;
}

fn key_from_name(raw: &str) -> Option<(u32, String)> {
    let upper = raw.to_ascii_uppercase();
    // 事件里底层库输出 Code::KeyQ / Code::Digit1 这类 Dom 风格名，统一规范为 Q / 1。
    if let Some(rest) = upper.strip_prefix("KEY") {
        if rest.len() == 1 && rest.as_bytes()[0].is_ascii_uppercase() { return Some((rest.as_bytes()[0] as u32, rest.to_string())); }
    }
    if let Some(rest) = upper.strip_prefix("DIGIT") {
        if rest.len() == 1 && rest.as_bytes()[0].is_ascii_digit() { return Some((rest.as_bytes()[0] as u32, rest.to_string())); }
    }
    if upper.len() == 1 {
        let c = upper.as_bytes()[0];
        if c.is_ascii_uppercase() || c.is_ascii_digit() {
            return Some((c as u32, upper));
        }
    }
    let fixed: Option<(u32, &str)> = match upper.as_str() {
        "SPACE" => Some((0x20, "Space")),
        "ENTER" | "RETURN" => Some((0x0D, "Enter")),
        "TAB" => Some((0x09, "Tab")),
        "ESC" | "ESCAPE" => Some((0x1B, "Esc")),
        "BACKSPACE" => Some((0x08, "Backspace")),
        "DELETE" | "DEL" => Some((0x2E, "Delete")),
        "INSERT" | "INS" => Some((0x2D, "Insert")),
        "HOME" => Some((0x24, "Home")),
        "END" => Some((0x23, "End")),
        "PAGEUP" | "PGUP" => Some((0x21, "PageUp")),
        "PAGEDOWN" | "PGDN" => Some((0x22, "PageDown")),
        "UP" | "ARROWUP" => Some((0x26, "Up")),
        "DOWN" | "ARROWDOWN" => Some((0x28, "Down")),
        "LEFT" | "ARROWLEFT" => Some((0x25, "Left")),
        "RIGHT" | "ARROWRIGHT" => Some((0x27, "Right")),
        "PRINTSCREEN" | "PRTSC" | "SNAPSHOT" => Some((0x2C, "PrintScreen")),
        "PAUSE" | "BREAK" => Some((0x13, "Pause")),
        _ => None,
    };
    if let Some((vk, name)) = fixed { return Some((vk, name.to_string())); }
    if let Some(rest) = upper.strip_prefix('F') {
        if let Ok(n) = rest.parse::<u32>() {
            if (1..=24).contains(&n) { return Some((0x6F + n, upper)); }
        }
    }
    None
}

/// 解析 'Ctrl+Alt+Space' 等格式，规范化修饰键顺序为 Ctrl Alt Shift Win。
pub fn parse_accel(raw: &str) -> Option<Accel> {
    let mut ctrl = false; let mut alt = false; let mut shift = false; let mut win = false;
    let mut main: Option<&str> = None;
    for tok in raw.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if main.is_some() { return None; }
        match tok.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            "win" | "super" | "meta" | "cmd" | "command" => win = true,
            _ => main = Some(tok),
        }
    }
    let main = main?;
    if main.eq_ignore_ascii_case("ctrl") || main.eq_ignore_ascii_case("alt") || main.eq_ignore_ascii_case("shift") || main.eq_ignore_ascii_case("win") {
        return None;
    }
    let (vk, name) = key_from_name(main)?;
    Some(Accel { ctrl, alt, shift, win, vk, name })
}

pub fn plugin_accel(canonical: &str) -> String {
    // global-hotkey 用 Super 表示 Win 键；其余名称与前端规范一致。
    canonical.replace("Win+", "Super+")
}

fn system_info(canonical: &str) -> Option<(&'static str, &'static str)> {
    let table = [
        ("Win+R", "打开运行对话框"),
        ("Win+L", "锁定电脑"),
        ("Win+D", "显示桌面"),
        ("Win+E", "打开文件资源管理器"),
        ("Win+I", "打开 Windows 设置"),
        ("Win+Tab", "任务视图"),
        ("Win+Q", "Windows 搜索"),
        ("Win+Space", "切换输入法"),
        ("Alt+Tab", "切换应用窗口"),
        ("Alt+F4", "关闭当前窗口"),
        ("Ctrl+Shift+Esc", "打开任务管理器"),
        ("Ctrl+Alt+Del", "系统安全选项"),
        ("PrintScreen", "截屏"),
        ("Win+Shift+S", "截图工具"),
    ];
    table.iter().find(|(k, _)| k.eq_ignore_ascii_case(canonical)).map(|(k, d)| (*k, *d))
}

fn advisory_for(canonical: &str) -> Option<String> {
    match canonical {
        "Alt+Space" => Some("Windows 窗口系统菜单键：即使体检显示可注册，真实按键也可能被系统优先处理，不建议作为唤起键".into()),
        "Ctrl+Space" => Some("中文输入法常用切换键，输入法可能优先接管".into()),
        "Ctrl+Alt+Space" => None,
        "Alt+F4" | "Alt+Tab" => Some("Windows 窗口管理常用键".into()),
        _ => None,
    }
}

fn own_owner(canonical: &str) -> Option<String> {
    let active = crate::active_panel_key();
    if !active.is_empty() && active.eq_ignore_ascii_case(canonical) {
        return Some("须弥 · 面板唤起键".to_string());
    }
    if canonical.eq_ignore_ascii_case("Esc") {
        return Some("须弥 · 面板关闭键(Esc)".to_string());
    }
    for tool in crate::store::load_tools() {
        if let Some(hk) = tool.hotkey {
            if let Some(p) = parse_accel(&hk) {
                if p.canonical().eq_ignore_ascii_case(canonical) {
                    return Some(format!("须弥工具「{}」", tool.name));
                }
            }
        }
    }
    None
}

#[cfg(windows)]
fn probe_native(vk: u32, mods: u32) -> Result<(), windows::core::Error> {
    const PROBE_ID: i32 = 0x7A41;
    use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS};
    // 0x4000 = MOD_NOREPEAT；探测 ID 仅本线程临时使用。
    let full = HOT_KEY_MODIFIERS(mods | 0x4000);
    unsafe {
        RegisterHotKey(None, PROBE_ID, full, vk)?;
        let _ = UnregisterHotKey(None, PROBE_ID);
    }
    Ok(())
}

/// 把 tauri-plugin-global-shortcut 事件里的 key（如 "control+alt+Space"）转成与前端一致的规范名。
pub fn canonical_event_key(raw: &str) -> Option<String> {
    if raw.eq_ignore_ascii_case("escape") { return Some("Esc".to_string()); }
    let mapped = raw
        .split('+')
        .map(|t| match t.trim().to_ascii_lowercase().as_str() {
            "control" | "ctrl" => "Ctrl".to_string(),
            "alt" | "option" => "Alt".to_string(),
            "shift" => "Shift".to_string(),
            "super" | "win" | "meta" | "cmd" | "command" => "Win".to_string(),
            other => other.to_string(),
        })
        .collect::<Vec<_>>()
        .join("+");
    parse_accel(&mapped).map(|p| p.canonical())
}

pub fn probe_one(raw: &str) -> HotkeyProbe {
    let key = raw.trim().to_string();
    let parsed = match parse_accel(raw) {
        Some(p) => p,
        None => return HotkeyProbe { key, status: "invalid".into(), owner: None, note: Some("无法识别这个按键组合".into()), advisory: None },
    };
    let canonical = parsed.canonical();
    let advisory = advisory_for(&canonical);
    let vk = parsed.vk;
    let win_mods = parsed.win_mods();
    if let Some(owner) = own_owner(&canonical) {
        return HotkeyProbe { key: canonical, status: "self".into(), owner: Some(owner), note: None, advisory };
    }
    #[cfg(windows)]
    {
        match probe_native(vk, win_mods) {
            Ok(_) => HotkeyProbe { key: canonical, status: "free".into(), owner: None, note: None, advisory },
            Err(e) => {
                let win32 = (e.code().0 as u32) & 0xFFFF;
                if win32 == 1409 {
                    if let Some((k, desc)) = system_info(&canonical) {
                        return HotkeyProbe { key: k.to_string(), status: "system".into(), owner: Some("Windows 系统".into()), note: Some(desc.to_string()), advisory };
                    }
                    HotkeyProbe { key: canonical, status: "occupied".into(), owner: None, note: Some("已有其他程序注册了这个组合键".into()), advisory }
                } else {
                    HotkeyProbe { key: canonical, status: "invalid".into(), owner: None, note: Some(format!("该组合无法注册（错误码 {}），请换一个组合", win32)), advisory }
                }
            }
        }
    }
    #[cfg(not(windows))]
    { HotkeyProbe { key: canonical, status: "invalid".into(), owner: None, note: Some("仅支持 Windows".into()), advisory } }
}

#[tauri::command]
pub fn probe_hotkeys(candidates: Vec<String>) -> Vec<HotkeyProbe> {
    candidates.iter().map(|c| probe_one(c)).collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub panel_hotkey: Option<String>,
}

fn settings_path() -> PathBuf { crate::store::data_dir().join("settings.json") }
fn load_settings() -> Settings {
    fs::read_to_string(settings_path()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn save_settings(s: &Settings) -> Result<(), String> {
    let path = settings_path();
    if let Some(p) = path.parent() { fs::create_dir_all(p).map_err(|e| e.to_string())?; }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

/// 启动时注册面板唤起键：优先用户保存的键，否则按候选顺序取第一个真正注册成功的。
pub fn init_panel_hotkey(app: &AppHandle) {
    let mut active = String::new();
    if let Some(saved) = load_settings().panel_hotkey {
        if let Some(parsed) = parse_accel(&saved) {
            if advisory_for(&parsed.canonical()).is_none() {
                let sc_str = plugin_accel(&parsed.canonical());
                if let Ok(sc) = sc_str.parse::<Shortcut>() {
                    match app.global_shortcut().register(sc) {
                        Ok(_) => active = parsed.canonical(),
                        Err(e) => eprintln!("[Sumeru] 保存的唤起键 {} 不可用，回退候选: {}", saved, e),
                    }
                }
            }
        }
    }
    if active.is_empty() {
        for cand in crate::PANEL_KEYS {
            match app.global_shortcut().register(*cand) {
                Ok(_) => { active = (*cand).to_string(); break; }
                Err(e) => eprintln!("[Sumeru] 唤起键 {} 不可用: {}", cand, e),
            }
        }
    }
    if active.is_empty() { eprintln!("[Sumeru] 所有候选唤起键均被占用"); }
    crate::set_active_panel_key(active);
    let _ = app.global_shortcut().register("Escape");
}

#[tauri::command]
pub fn set_panel_hotkey(app: AppHandle, accelerator: String) -> Result<String, String> {
    let parsed = parse_accel(&accelerator).ok_or_else(|| "无法识别的快捷键格式".to_string())?;
    if parsed.win { return Err("面板唤起键暂不支持 Win 组合，请改用 Ctrl / Alt / Shift 或单键".into()); }
    if parsed.name == "Esc" { return Err("Esc 固定用于关闭面板，请选择其它按键".into()); }
    let canonical = parsed.canonical();
    if let Some(adv) = advisory_for(&canonical) {
        return Err(format!("{}，请换一个组合", adv));
    }
    let old = crate::active_panel_key();
    if old.eq_ignore_ascii_case(&canonical) { return Ok(old); }
    if let Some(owner) = own_owner(&canonical) { return Err(format!("已被{}占用", owner)); }
    let sc_str = plugin_accel(&canonical);
    let sc = sc_str.parse::<Shortcut>().map_err(|_| "不支持的快捷键".to_string())?;
    app.global_shortcut().register(sc).map_err(|_| "该快捷键可能已被其他程序占用，请换一个".to_string())?;
    if !old.is_empty() {
        if let Ok(old_sc) = plugin_accel(&old).parse::<Shortcut>() { let _ = app.global_shortcut().unregister(old_sc); }
    }
    crate::set_active_panel_key(canonical.clone());
    let mut s = load_settings(); s.panel_hotkey = Some(canonical.clone());
    if let Err(e) = save_settings(&s) { eprintln!("[Sumeru] 保存设置失败: {}", e); }
    Ok(canonical)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parse_and_normalize() {
        let a = parse_accel("alt+ctrl+space").unwrap();
        assert_eq!(a.canonical(), "Ctrl+Alt+Space"); assert_eq!(a.vk, 0x20);
        let b = parse_accel("Shift+Meta+F12").unwrap();
        assert_eq!(b.canonical(), "Shift+Win+F12"); assert_eq!(b.vk, 0x7B);
        assert!(parse_accel("Ctrl+Alt").is_none());
    }
    #[test]
    fn invalid_and_modifier_checks() {
        assert!(parse_accel("Ctrl+?").is_none());
        assert!(!parse_accel("F5").unwrap().has_modifier());
        assert_eq!(parse_accel("F8").unwrap().canonical(), "F8");
        assert!(parse_accel("Alt+Space").unwrap().has_modifier());
    }
    #[test]
    fn event_names_map_to_canonical() {
        assert_eq!(canonical_event_key("control+alt+KeyQ").as_deref(), Some("Ctrl+Alt+Q"));
        assert_eq!(canonical_event_key("control+alt+Space").as_deref(), Some("Ctrl+Alt+Space"));
        assert_eq!(canonical_event_key("alt+keyw").as_deref(), Some("Alt+W"));
        assert_eq!(canonical_event_key("Escape").as_deref(), Some("Esc"));
        assert_eq!(canonical_event_key("control+shift+Digit1").as_deref(), Some("Ctrl+Shift+1"));
    }

    #[test]
    fn system_infos_cover_reserved() {
        assert_eq!(system_info("win+r").map(|x| x.0), Some("Win+R"));
        assert!(system_info("Ctrl+Alt+Space").is_none());
        assert!(advisory_for("Alt+Space").is_some());
    }
}