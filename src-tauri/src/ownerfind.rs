//! 全局热键占用者定位：无注入、无第三方依赖。
//! Windows 不公开 RegisterHotKey 的注册者，这里通过观察按键后哪个窗口弹出或抢占前台来归属进程；
//! 后台静默响应、键盘钩子类程序无法识别。
use serde::Serialize;
use std::collections::HashSet;
use std::ffi::c_void;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{BOOL, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, PostMessageW, SetForegroundWindow, ShowWindowAsync, SwitchToThisWindow, WM_KEYDOWN, WM_KEYUP, SW_HIDE, SW_MINIMIZE, SW_SHOWNA};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerHit {
    pub pid: u32,
    pub process: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub hwnd: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerWatchStatus {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hit: Option<OwnerHit>,
    pub remaining_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

struct Inner {
    generation: u64,
    state: String,
    hit: Option<OwnerHit>,
    remaining_ms: u64,
    message: Option<String>,
    deadline: Option<Instant>,
}

#[derive(Clone)]
pub struct OwnerWatcher { inner: Arc<Mutex<Inner>> }

impl OwnerWatcher {
    pub fn new() -> Self {
        Self { inner: Arc::new(Mutex::new(Inner {
            generation: 0, state: "idle".into(), hit: None, remaining_ms: 0, message: None, deadline: None,
        })) }
    }
}

fn raw(hwnd: HWND) -> isize { hwnd.0 as isize }
fn hwnd_from(raw_id: isize) -> HWND { HWND(raw_id as *mut c_void) }
fn pid_of(hwnd: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)); }
    pid
}
fn window_title(hwnd: HWND) -> String {
    let mut buf = [0u16; 512];
    let n = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if n > 0 { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() }
}
fn class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) };
    if n > 0 { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() }
}
fn window_area(hwnd: HWND) -> i64 {
    let mut rect = Default::default();
    if unsafe { GetWindowRect(hwnd, &mut rect) }.is_ok() {
        let w = (rect.right - rect.left).max(0) as i64;
        let h = (rect.bottom - rect.top).max(0) as i64;
        w * h
    } else { 0 }
}
fn ignored_class(class: &str) -> bool {
    matches!(class.to_ascii_lowercase().as_str(),
        "tooltips_class32" | "sysshadow" | "gdi+ hook window class" | "ime" | "msctfime ui" | "printwindow" | "oleMainThreadWndClass")
}

struct VisibleCtx<'a> { self_pid: u32, baseline: Option<&'a HashSet<isize>>, out: Vec<(isize, u32, i64)> }

unsafe extern "system" fn enum_visible_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut VisibleCtx);
    let pid = pid_of(hwnd);
    if pid != 0 && pid != ctx.self_pid && unsafe { IsWindowVisible(hwnd) }.as_bool() {
        let r = raw(hwnd);
        let is_new = ctx.baseline.map(|b| !b.contains(&r)).unwrap_or(true);
        if is_new && !ignored_class(&class_name(hwnd)) {
            let area = window_area(hwnd);
            if area >= 48 { ctx.out.push((r, pid, area)); }
        }
    }
    BOOL(1)
}

fn list_windows(self_pid: u32, baseline: Option<&HashSet<isize>>) -> Vec<(isize, u32, i64)> {
    let mut ctx = VisibleCtx { self_pid, baseline, out: Vec::new() };
    unsafe { let _ = EnumWindows(Some(enum_visible_proc), LPARAM(&mut ctx as *mut _ as isize)); }
    ctx.out
}

fn process_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u16; 2048];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_FORMAT(0), PWSTR(buf.as_mut_ptr()), &mut size).is_ok();
        let _ = CloseHandle(handle);
        if ok && size > 0 { Some(String::from_utf16_lossy(&buf[..size as usize])) } else { None }
    }
}

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }

fn file_version_description(path: &str) -> Option<String> {
    unsafe {
        let wpath = wide(path);
        let size = GetFileVersionInfoSizeW(PCWSTR(wpath.as_ptr()), None);
        if size == 0 { return None; }
        let mut data = vec![0u8; size as usize];
        if GetFileVersionInfoW(PCWSTR(wpath.as_ptr()), None, size, data.as_mut_ptr() as *mut c_void).is_err() { return None; }
        let tq = wide("\\VarFileInfo\\Translation");
        let mut ptr: *mut c_void = std::ptr::null_mut();
        let mut len = 0u32;
        if !VerQueryValueW(data.as_ptr() as *const c_void, PCWSTR(tq.as_ptr()), &mut ptr, &mut len).as_bool() || ptr.is_null() || len < 4 { return None; }
        let words = std::slice::from_raw_parts(ptr as *const u16, (len / 2) as usize);
        let pairs = [(words[0], words[1]), (0x0409u16, 0x04B0u16), (0x0804u16, 0x04B0u16)];
        for (lang, cp) in pairs {
            let q = wide(&format!("\\StringFileInfo\\{:04X}{:04X}\\FileDescription", lang, cp));
            let mut p: *mut c_void = std::ptr::null_mut();
            let mut l = 0u32;
            if VerQueryValueW(data.as_ptr() as *const c_void, PCWSTR(q.as_ptr()), &mut p, &mut l).as_bool() && !p.is_null() && l > 0 {
                let slice = std::slice::from_raw_parts(p as *const u16, l as usize);
                let s = String::from_utf16_lossy(slice).trim_matches('\0').trim().to_string();
                if !s.is_empty() { return Some(s); }
            }
        }
        None
    }
}

fn friendly_alias(process: &str) -> Option<&'static str> {
    match process.to_ascii_lowercase().as_str() {
        "weixin.exe" | "wechat.exe" => Some("微信"),
        "wechatappex.exe" => Some("微信小程序"),
        "weixin" | "wechat" => Some("微信"),
        "wecom.exe" | "wxwork.exe" => Some("企业微信"),
        "qq.exe" => Some("QQ"),
        "tim.exe" => Some("TIM"),
        "feishu.exe" | "lark.exe" => Some("飞书"),
        "dingtalk.exe" => Some("钉钉"),
        "ttime.exe" => Some("TTime"),
        "everything.exe" => Some("Everything"),
        "quark.exe" => Some("夸克"),
        "wemail.exe" => Some("WeMail"),
        "windowsterminal.exe" | "wt.exe" => Some("Windows Terminal"),
        "powershell.exe" | "pwsh.exe" => Some("PowerShell"),
        "cmd.exe" => Some("命令提示符"),
        "notepad.exe" => Some("记事本"),
        "code.exe" => Some("VS Code"),
        "devenv.exe" => Some("Visual Studio"),
        "explorer.exe" => Some("文件资源管理器"),
        _ => None,
    }
}

/// 找到当前进程的 Tauri 主窗口句柄（用于自动检测后把焦点交还给须弥面板）。
struct PanelCtx { pid: u32, found: isize }
unsafe extern "system" fn enum_panel_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut PanelCtx);
    if pid_of(hwnd) == ctx.pid && unsafe { IsWindowVisible(hwnd) }.as_bool() {
        if class_name(hwnd) == "Tauri Window" { ctx.found = raw(hwnd); }
    }
    BOOL(1)
}
fn find_panel_hwnd(self_pid: u32) -> isize {
    let mut ctx = PanelCtx { pid: self_pid, found: 0 };
    unsafe { let _ = EnumWindows(Some(enum_panel_proc), LPARAM(&mut ctx as *mut _ as isize)); }
    ctx.found
}

fn describe(pid: u32, hwnd_raw: isize) -> OwnerHit {
    let path = process_path(pid);
    let process = path.as_deref().and_then(|p| Path::new(p).file_name()).and_then(|n| n.to_str()).map(|s| s.to_string()).unwrap_or_else(|| format!("PID {}", pid));
    let friendly = friendly_alias(&process).map(|s| s.to_string())
        .or_else(|| path.as_deref().and_then(file_version_description))
        .or_else(|| path.as_deref().and_then(|p| Path::new(p).file_stem()).and_then(|n| n.to_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| process.clone());
    let title = window_title(hwnd_from(hwnd_raw));
    OwnerHit { pid, process, name: friendly, path, title: if title.trim().is_empty() { None } else { Some(title) }, hwnd: hwnd_raw as i64 }
}

fn finish_found(inner: &Arc<Mutex<Inner>>, generation: u64, hit: OwnerHit) {
    if let Ok(mut g) = inner.lock() { if g.generation == generation { g.state = "found".into(); g.remaining_ms = 0; g.hit = Some(hit); g.message = None; } }
}

/// 按给定的热键组合模拟按下并松开（用于「自动定位」：无需用户手动按键）。
/// 注意：只适用于当前确实由其他应用占用的组合；调用前须确保组合合法且带有至少一个修饰键或功能键。
#[cfg(windows)]
fn simulate_hotkey_press(accel: &crate::hotkeys::Accel) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_CONTROL, VK_MENU, VK_LWIN, VK_SHIFT};
    // 先抬起可能残留的修饰键，避免 Ctrl/Alt 粘滞。
    unsafe {
        for vk in [VK_CONTROL.0, VK_MENU.0, VK_SHIFT.0, VK_LWIN.0] { keybd_event(vk as u8, 0, KEYEVENTF_KEYUP, 0); }
    }
    std::thread::sleep(Duration::from_millis(40));
    let mut downs: Vec<u8> = Vec::new();
    if accel.ctrl { downs.push(0x11); }
    if accel.alt { downs.push(0x12); }
    if accel.shift { downs.push(0x10); }
    if accel.win { downs.push(0x5B); }
    let main = accel.vk as u8;
    unsafe {
        for vk in &downs { keybd_event(*vk, 0, KEYBD_EVENT_FLAGS(0), 0); std::thread::sleep(Duration::from_millis(35)); }
        keybd_event(main, 0, KEYBD_EVENT_FLAGS(0), 0);
        std::thread::sleep(Duration::from_millis(60));
        keybd_event(main, 0, KEYEVENTF_KEYUP, 0);
        std::thread::sleep(Duration::from_millis(30));
        for vk in downs.iter().rev() { keybd_event(*vk, 0, KEYEVENTF_KEYUP, 0); std::thread::sleep(Duration::from_millis(25)); }
    }
}

#[cfg(not(windows))]
fn simulate_hotkey_press(_accel: &crate::hotkeys::Accel) {}
/// 自动检测触发的应用窗口在识别完成后如何恢复，避免用户还得手动关掉/切回：
/// - `fresh_window = Some(hwnd)`：本次按下热键新冒出来的窗口（如翻译弹窗） → 发送 WM_CLOSE 尝试关闭；
/// - `activated_existing = Some(hwnd)`：热键把原本已存在但被最小化/隐藏的窗口拉到前台 → 先最小化还原，再切回须弥面板；
/// - 无论哪种情况，最后把前台焦点交还给须弥主窗口，让面板继续显示在用户面前。
#[cfg(windows)]
fn restore_after_trigger(fresh_window: Option<isize>, activated_existing: Option<isize>, panel_hwnd: isize) {
    // 等 140ms 让应用把触发后的窗口变化做完再恢复。
    std::thread::sleep(Duration::from_millis(140));
    if let Some(h) = fresh_window {
        if h != 0 {
            unsafe {
                let hwnd = hwnd_from(h);
                if IsWindow(Some(hwnd)).as_bool() {
                    // 投递 Esc 让应用自己取消（保持内部状态正常）；不用 WM_CLOSE，它会让微信认为截图仍在进行。
                    let _ = PostMessageW(Some(hwnd), WM_KEYDOWN, windows::Win32::Foundation::WPARAM(0x1B), windows::Win32::Foundation::LPARAM(0));
                    std::thread::sleep(Duration::from_millis(40));
                    let _ = PostMessageW(Some(hwnd), WM_KEYUP, windows::Win32::Foundation::WPARAM(0x1B), windows::Win32::Foundation::LPARAM(0));
                    std::thread::sleep(Duration::from_millis(160));
                    if IsWindow(Some(hwnd)).as_bool() && IsWindowVisible(hwnd).as_bool() {
                        let _ = ShowWindowAsync(hwnd, SW_HIDE);
                    }
                }
            }
        }
    }
    if let Some(h) = activated_existing {
        if h != 0 {
            // 被重新激活的已有窗口：最小化还原到后台状态，不关闭整窗。
            std::thread::sleep(Duration::from_millis(100));
            unsafe {
                let hwnd = hwnd_from(h);
                if IsWindow(Some(hwnd)).as_bool() { let _ = ShowWindowAsync(hwnd, SW_MINIMIZE); }
            }
        }
    }
    // 焦点交还须弥主面板。
    std::thread::sleep(Duration::from_millis(90));
    unsafe {
        if panel_hwnd != 0 {
            let p = hwnd_from(panel_hwnd);
            let _ = ShowWindowAsync(p, SW_SHOWNA);
            let _ = SetForegroundWindow(p);
            SwitchToThisWindow(p, true);
        }
    }
}

#[cfg(not(windows))]
fn restore_after_trigger(_fresh_window: Option<isize>, _activated_existing: Option<isize>, _panel_hwnd: isize) {}


/// 自动定位：启动观察器后立即由须弥模拟按下该热键，观察哪个应用响应（弹出新窗口/切到前台/收起窗口）。
/// `accelerator` 为空时退化为旧的手动按压模式，不注入任何按键。
#[tauri::command]
pub fn owner_watch_start_auto(watcher: tauri::State<'_, OwnerWatcher>, accelerator: Option<String>, seconds: Option<u64>) -> Result<(), String> {
    owner_watch_start_inner(watcher, seconds, true)?;
    if let Some(raw) = accelerator {
        if let Some(parsed) = crate::hotkeys::parse_accel(&raw) {
            // 裸字母/数字会变成普通输入，只自动注入修饰键组合或 F1-F24。
            let is_fn = parsed.vk >= 0x70 && parsed.vk <= 0x87;
            let canonical = parsed.canonical().to_ascii_lowercase();
            let dangerous = parsed.win || canonical == "alt+f4" || canonical == "alt+tab" || canonical == "ctrl+shift+esc" || canonical == "ctrl+alt+del" || canonical == "printscreen" || canonical == "pause";
            if (parsed.has_modifier() || is_fn) && !dangerous {
                std::thread::sleep(Duration::from_millis(350));
                simulate_hotkey_press(&parsed);
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn owner_watch_start(watcher: tauri::State<'_, OwnerWatcher>, seconds: Option<u64>) -> Result<(), String> {
    owner_watch_start_inner(watcher, seconds, false)
}

fn owner_watch_start_inner(watcher: tauri::State<'_, OwnerWatcher>, seconds: Option<u64>, auto_restore: bool) -> Result<(), String> {
    let secs = seconds.unwrap_or(12).clamp(3, 30);
    let self_pid = std::process::id();
    let baseline: HashSet<isize> = list_windows(self_pid, None).into_iter().map(|(h, _, _)| h).collect();
    let fg_before = raw(unsafe { GetForegroundWindow() });
    // 自动检测时记录面板句柄，用于恢复阶段归还焦点。
    let panel_hwnd = if auto_restore {
        // 当前进程的可见 Tauri 主窗口。
        find_panel_hwnd(self_pid)
    } else { 0 };
    let inner = watcher.inner.clone();
    let generation = {
        let mut g = inner.lock().map_err(|_| "状态锁失败".to_string())?;
        g.generation += 1; g.state = "watching".into(); g.hit = None; g.message = None;
        g.remaining_ms = secs * 1000; g.deadline = Some(Instant::now() + Duration::from_secs(secs)); g.generation
    };
    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(secs);
        let mut last_fg_raw = fg_before;
        loop {
            std::thread::sleep(Duration::from_millis(25));
            { let Ok(g) = inner.lock() else { return; }; if g.generation != generation { return; } }
            let now = Instant::now();
            if now >= deadline {
                if let Ok(mut g) = inner.lock() { if g.generation == generation { g.state = "timeout".into(); g.remaining_ms = 0; g.message = Some("没有观察到窗口或焦点响应：占用者可能是后台静默响应、输入法或键盘钩子程序，仅凭系统公开接口无法确定。".into()); } }
                return;
            }
            if let Ok(mut g) = inner.lock() { if g.generation == generation { g.remaining_ms = deadline.saturating_duration_since(now).as_millis() as u64; } }

            // 1) 新出现的可见窗口：热键唤起了原本隐藏或不存在的窗口。
            let fresh = list_windows(self_pid, Some(&baseline));
            if let Some(&(hr, pid, _area)) = fresh.iter().max_by_key(|&&(_, _, area)| area) {
                std::thread::sleep(Duration::from_millis(80));
                { let Ok(g) = inner.lock() else { return; }; if g.generation != generation { return; } }
                let fg2 = unsafe { GetForegroundWindow() }; let r2 = raw(fg2); let p2 = pid_of(fg2);
                let chosen = if r2 != 0 && r2 != fg_before && p2 != self_pid && fresh.iter().any(|&(h, p, _)| h == r2 || p == p2) { (r2, p2) } else { (hr, pid) };
                let hit = describe(chosen.1, chosen.0);
                if auto_restore { restore_after_trigger(Some(chosen.0), None, panel_hwnd); }
                finish_found(&inner, generation, hit);
                return;
            }

            // 2) 只有前台变化没有新窗口：占用者把已有窗口提前，或隐藏了自己的窗口。
            let fg = unsafe { GetForegroundWindow() };
            let r = raw(fg);
            let pid = pid_of(fg);
            if r != last_fg_raw && pid != self_pid {
                let fg_class = class_name(fg);
                let shell_foreground = matches!(fg_class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "MultitaskingViewFrame");
                let target_pid = if r == 0 || shell_foreground {
                    let prev_pid = pid_of(hwnd_from(last_fg_raw));
                    if prev_pid != 0 && prev_pid != self_pid { prev_pid } else { 0 }
                } else if last_fg_raw != 0 && (!unsafe { IsWindowVisible(hwnd_from(last_fg_raw)) }.as_bool() || unsafe { IsIconic(hwnd_from(last_fg_raw)) }.as_bool()) {
                    // 原前台窗口被隐藏或最小化：通常是占用者响应热键后收起窗口。
                    let prev_pid = pid_of(hwnd_from(last_fg_raw));
                    if prev_pid != 0 && prev_pid != self_pid { prev_pid } else { pid }
                } else { pid };
                if target_pid != 0 && target_pid != self_pid {
                    let chosen_raw = if target_pid == pid { r } else { last_fg_raw };
                    let hit = describe(target_pid, chosen_raw);
                    if auto_restore {
                        // 只对“把已有窗口抢到前台”的情况做最小化；占用者自己收起窗口的无需处理。
                        let was_collapsed = last_fg_raw != 0 && target_pid != pid;
                        let reactivated = if was_collapsed { None } else { Some(chosen_raw) };
                        restore_after_trigger(None, reactivated, panel_hwnd);
                    }
                    finish_found(&inner, generation, hit);
                    return;
                }
            }
            last_fg_raw = r;
        }
    });
    Ok(())
}

#[tauri::command]
pub fn owner_watch_status(watcher: tauri::State<'_, OwnerWatcher>) -> OwnerWatchStatus {
    let g = watcher.inner.lock().unwrap_or_else(|e| e.into_inner());
    OwnerWatchStatus { state: g.state.clone(), hit: g.hit.clone(), remaining_ms: g.remaining_ms, message: g.message.clone() }
}

#[tauri::command]
pub fn owner_watch_cancel(watcher: tauri::State<'_, OwnerWatcher>) {
    if let Ok(mut g) = watcher.inner.lock() { g.generation += 1; g.state = "idle".into(); g.remaining_ms = 0; g.message = None; g.hit = None; }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ignored_system_helper_classes() {
        assert!(ignored_class("tooltips_class32"));
        assert!(ignored_class("SysShadow"));
        assert!(!ignored_class("Notepad"));
    }
    #[test]
    fn known_app_aliases() {
        assert_eq!(friendly_alias("Weixin.exe"), Some("微信"));
        assert_eq!(friendly_alias("qq.exe"), Some("QQ"));
        assert_eq!(friendly_alias("unknown-app.exe"), None);
    }
    #[test]
    fn describe_current_process() {
        let h = describe(std::process::id(), 0);
        assert_eq!(h.pid, std::process::id());
        assert!(h.process.to_lowercase().ends_with(".exe") || h.process.starts_with("PID "));
        assert!(!h.name.is_empty());
    }
}
