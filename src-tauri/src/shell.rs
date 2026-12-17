use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DropCandidate {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

pub fn stem_name(path: &str) -> String {
    std::path::Path::new(path)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(path)
        .to_string()
}

/// 解析 .url Internet 快捷方式的 [InternetShortcut] URL= 字段。
pub fn parse_url_file(content: &str) -> Option<String> {
    for line in content.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("URL=").or_else(|| t.strip_prefix("url=")) {
            let url = rest.trim();
            if !url.is_empty() { return Some(url.to_string()); }
        }
    }
    None
}

pub fn classify_plain(path: &str, is_dir: bool) -> DropCandidate {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let name = if is_dir {
        std::path::Path::new(path).file_name().and_then(|s| s.to_str()).unwrap_or(path).to_string()
    } else { stem_name(path) };
    if is_dir {
        DropCandidate { name, kind: "file".into(), target: path.to_string(), args: None, source: None }
    } else if matches!(ext.as_str(), "exe" | "com" | "msi" | "appref-ms" | "bat" | "cmd") {
        DropCandidate { name, kind: "app".into(), target: path.to_string(), args: None, source: None }
    } else {
        DropCandidate { name, kind: "file".into(), target: path.to_string(), args: None, source: None }
    }
}

/// 将拖入路径批量解析为可注册候选：支持 .exe/.lnk/.url/文件夹和其它文件。
pub fn resolve_paths(paths: Vec<String>) -> Vec<DropCandidate> {
    let mut out = Vec::new();
    for p in paths {
        if p.trim().is_empty() { continue; }
        if let Some(c) = resolve_one(&p) { out.push(c); }
    }
    out
}

fn resolve_one(path: &str) -> Option<DropCandidate> {
    let meta = std::fs::metadata(path).ok();
    let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
    let ext = std::path::Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "lnk" => resolve_lnk(path),
        "url" => {
            let content = std::fs::read_to_string(path).ok()?;
            let url = parse_url_file(&content)?;
            Some(DropCandidate { name: stem_name(path), kind: "url".into(), target: url, args: None, source: Some(path.to_string()) })
        }
        _ => Some(classify_plain(path, is_dir)),
    }
}

#[cfg(windows)]
fn resolve_lnk(path: &str) -> Option<DropCandidate> {
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink, SLGP_RAWPATH};

    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = init.is_ok();
        let result = (|| -> Option<DropCandidate> {
            let wide_path: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            let persist: IPersistFile = link.cast().ok()?;
            persist.Load(PCWSTR(wide_path.as_ptr()), STGM_READ).ok()?;
            let mut target_buf = [0u16; 2048];
            let mut args_buf = [0u16; 4096];
            let mut desc_buf = [0u16; 1024];
            let _ = link.GetPath(&mut target_buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32);
            let _ = link.GetArguments(&mut args_buf);
            let _ = link.GetDescription(&mut desc_buf);
            let target = wide_until_nul(&target_buf);
            let args = wide_until_nul(&args_buf);
            let desc = wide_until_nul(&desc_buf);
            let name = { let d = desc.trim(); if d.is_empty() { stem_name(path) } else { d.to_string() } };
            if target.trim().is_empty() {
                return Some(DropCandidate { name: stem_name(path), kind: "app".into(), target: path.to_string(), args: None, source: Some(path.to_string()) });
            }
            let lower = target.to_ascii_lowercase();
            let kind = if lower.starts_with("http://") || lower.starts_with("https://") { "url" }
                else if target.ends_with('\\') || std::fs::metadata(&target).map(|m| m.is_dir()).unwrap_or(false) { "file" }
                else if lower.ends_with(".exe") || lower.ends_with(".com") || lower.ends_with(".bat") || lower.ends_with(".cmd") || lower.ends_with(".msi") { "app" }
                else { "file" };
            Some(DropCandidate { name, kind: kind.into(), target, args: if args.trim().is_empty() { None } else { Some(args) }, source: Some(path.to_string()) })
        })();
        if should_uninit { CoUninitialize(); }
        result
    }
}

#[cfg(windows)]
fn wide_until_nul(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

#[cfg(not(windows))]
fn resolve_lnk(path: &str) -> Option<DropCandidate> {
    Some(DropCandidate { name: stem_name(path), kind: "app".into(), target: path.to_string(), args: None, source: Some(path.to_string()) })
}

#[tauri::command]
pub fn resolve_dropped_paths(paths: Vec<String>) -> Vec<DropCandidate> { resolve_paths(paths) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exe_becomes_app() {
        let c = classify_plain("C:\\Tools\\Notepad.exe", false);
        assert_eq!(c.kind, "app"); assert_eq!(c.name, "Notepad"); assert_eq!(c.target, "C:\\Tools\\Notepad.exe");
    }
    #[test]
    fn folder_becomes_file_with_full_name() {
        let c = classify_plain("C:\\Work\\Project.v2", true);
        assert_eq!(c.kind, "file"); assert_eq!(c.name, "Project.v2");
    }
    #[test]
    fn doc_is_file() {
        let c = classify_plain("C:\\docs\\readme.pdf", false);
        assert_eq!(c.kind, "file"); assert_eq!(c.name, "readme");
    }
    #[test]
    fn url_file_parsing() {
        let raw = "[InternetShortcut]\r\nURL=https://example.com/a?b=1\r\nIconIndex=0\r\n";
        assert_eq!(parse_url_file(raw).as_deref(), Some("https://example.com/a?b=1"));
        assert_eq!(parse_url_file("[InternetShortcut]\r\n"), None);
    }
}