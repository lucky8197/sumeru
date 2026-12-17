use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Emitter;
use uuid::Uuid;

const MAX_ITEMS: usize = 150;
const THUMB_SIDE: u32 = 180;
const MAX_TEXT_BYTES: usize = 200_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipRecord {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub link: bool,
    #[serde(default)]
    pub hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(default)]
    pub bytes: u64,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumb_file: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipDto {
    #[serde(flatten)]
    pub rec: ClipRecord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipDetail {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub html: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb: Option<String>,
}

/// 把纯文本转成精简的内联样式 HTML：普通段落 -> <p>，Markdown 无序/有序列表 -> <ul>/<ol>，行内 `code` 保留，空行分段。
pub fn text_to_html(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.split('\n').map(|l| l.trim_end()).collect();
    let mut out = String::new();
    let mut i = 0usize;
    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        if trimmed.is_empty() { i += 1; continue; }
        // 无序列表
        if trimmed.starts_with("- ") || trimmed.starts_with("* ") || trimmed.starts_with("• ") {
            out.push_str("<ul style=\"margin:4px 0 8px 0;padding-left:22px\">");
            while i < lines.len() {
                let t = lines[i].trim();
                if let Some(item) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")).or_else(|| t.strip_prefix("• ")) {
                    out.push_str(&format!("<li style=\"margin:2px 0\">{}</li>", inline_html(item.trim())));
                    i += 1;
                } else { break; }
            }
            out.push_str("</ul>");
            continue;
        }
        // 有序列表
        if let Some((_, rest)) = split_ordered_item(trimmed) {
            out.push_str(&format!("<ol style=\"margin:4px 0 8px 0;padding-left:22px\"><li style=\"margin:2px 0\">{}</li>", inline_html(rest.trim())));
            i += 1;
            while i < lines.len() {
                let t = lines[i].trim();
                if let Some((_, r)) = split_ordered_item(t) { out.push_str(&format!("<li style=\"margin:2px 0\">{}</li>", inline_html(r.trim()))); i += 1; } else { break; }
            }
            out.push_str("</ol>");
            continue;
        }
        // 普通段落：合并连续的非空非列表行
        let mut para = vec![trimmed.to_string()];
        i += 1;
        while i < lines.len() {
            let t = lines[i].trim();
            if t.is_empty() || t.starts_with("- ") || t.starts_with("* ") || t.starts_with("• ") || split_ordered_item(t).is_some() { break; }
            para.push(t.to_string()); i += 1;
        }
        out.push_str(&format!("<p style=\"margin:0 0 8px 0\">{}</p>", inline_html(&para.join("<br>"))));
    }
    if out.is_empty() { out.push_str("<p style=\"margin:0\"></p>"); }
    out
}

fn split_ordered_item(line: &str) -> Option<(u32, &str)> {
    let dot = line.find(". ")?;
    let num = &line[..dot];
    if num.is_empty() || !num.chars().all(|c| c.is_ascii_digit()) { return None; }
    Some((num.parse().ok()?, &line[dot + 2..]))
}

fn inline_html(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('`') {
        if let Some(end_rel) = rest[start + 1..].find('`') {
            out.push_str(&escape_html(&rest[..start]));
            let code = &rest[start + 1..start + 1 + end_rel];
            out.push_str(&format!("<code style=\"background:#eef1f5;padding:1px 4px;border-radius:3px;font-family:Consolas,monospace\">{}</code>", escape_html(code)));
            rest = &rest[start + 1 + end_rel + 1..];
        } else { break; }
    }
    out.push_str(&escape_html(rest));
    out
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}


fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64 }
fn hex(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{:02x}", b)).collect() }

#[derive(Clone)]
pub struct ClipManager {
    inner: Arc<Mutex<Vec<ClipRecord>>>,
    dir: Arc<PathBuf>,
    last_seq: Arc<Mutex<u32>>,
    self_seq: Arc<Mutex<u32>>,
}

impl ClipManager {
    pub fn new() -> Self { Self::with_dir(crate::store::data_dir().join("clipboard")) }

    pub fn with_dir(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(dir.join("images"));
        let _ = fs::create_dir_all(dir.join("thumbnails"));
        let mut items: Vec<ClipRecord> = fs::read_to_string(dir.join("history.json"))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        items.retain(|r| r.kind != "image" || (r.image_file.is_some() && r.thumb_file.is_some()));
        Self { inner: Arc::new(Mutex::new(items)), dir: Arc::new(dir), last_seq: Arc::new(Mutex::new(0)), self_seq: Arc::new(Mutex::new(0)) }
    }

    fn save(&self, items: &[ClipRecord]) {
        let path = self.dir.join("history.json");
        if let Ok(json) = serde_json::to_string_pretty(items) {
            let tmp = path.with_extension("json.tmp");
            if fs::write(&tmp, json).is_ok() { let _ = fs::rename(tmp, path); }
        }
    }

    fn remove_files(&self, rec: &ClipRecord) {
        for name in [rec.image_file.as_deref(), rec.thumb_file.as_deref()].into_iter().flatten() {
            let _ = fs::remove_file(self.dir.join(name));
        }
    }

    fn prune_locked(&self, items: &mut Vec<ClipRecord>) {
        if items.len() <= MAX_ITEMS { return; }
        let mut keep = Vec::with_capacity(MAX_ITEMS);
        let mut removed = Vec::new();
        for rec in items.drain(..) {
            if keep.len() < MAX_ITEMS || rec.pinned { keep.push(rec); } else { removed.push(rec); }
        }
        for rec in &removed { self.remove_files(rec); }
        *items = keep;
    }

    pub fn list(&self) -> Vec<ClipDto> {
        let items = { let g = self.inner.lock().unwrap_or_else(|e| e.into_inner()); g.clone() };
        items.into_iter().map(|rec| {
            let thumb = if rec.kind == "image" {
                rec.thumb_file.as_ref().and_then(|f| fs::read(self.dir.join(f)).ok())
                    .map(|bytes| format!("data:image/png;base64,{}", B64.encode(bytes)))
            } else { None };
            ClipDto { rec, thumb }
        }).collect()
    }

    pub fn add_text(&self, raw: &str) -> Option<ClipRecord> {
        let text = raw.trim_matches('\0').trim();
        if text.is_empty() { return None; }
        let clipped: String = if text.len() > MAX_TEXT_BYTES {
            let mut end = MAX_TEXT_BYTES;
            while end > 0 && !text.is_char_boundary(end) { end -= 1; }
            text[..end].to_string()
        } else { text.to_string() };
        let digest = hex(&Sha256::digest(clipped.as_bytes()));
        let hash = format!("txt:{}", digest);
        let mut items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(pos) = items.iter().position(|r| r.hash == hash) {
            let mut rec = items.remove(pos);
            rec.created_at = now_ms();
            let out = rec.clone();
            items.insert(0, rec);
            self.save(&items);
            return Some(out);
        }
        let lower = clipped.to_ascii_lowercase();
        let link = (lower.starts_with("http://") || lower.starts_with("https://")) && !clipped.chars().any(|c| c.is_whitespace());
        let rec = ClipRecord {
            id: Uuid::new_v4().to_string(), kind: "text".into(), link, hash,
            text: Some(clipped.clone()), width: None, height: None,
            bytes: clipped.len() as u64, created_at: now_ms(), pinned: false,
            image_file: None, thumb_file: None,
        };
        items.insert(0, rec.clone());
        self.prune_locked(&mut items);
        self.save(&items);
        Some(rec)
    }

    #[cfg(windows)]
    pub fn add_image_capture(&self, rgba: Vec<u8>, width: u32, height: u32, original_png: Option<Vec<u8>>) -> Result<Option<ClipRecord>, String> {
        if width == 0 || height == 0 || (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(4)).map_or(true, |n| n != rgba.len()) {
            return Err("invalid image size".into());
        }
        if rgba.len() > 400 * 1024 * 1024 { return Err("image too large".into()); }
        let mut hasher = Sha256::new();
        hasher.update(width.to_le_bytes());
        hasher.update(height.to_le_bytes());
        hasher.update(&rgba);
        let digest = hex(&hasher.finalize());
        let hash = format!("img:{}", digest);
        {
            let mut items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(pos) = items.iter().position(|r| r.hash == hash) {
                let mut rec = items.remove(pos);
                rec.created_at = now_ms();
                let out = rec.clone();
                items.insert(0, rec);
                self.save(&items);
                return Ok(Some(out));
            }
        }
        let img = image::RgbaImage::from_raw(width, height, rgba).ok_or_else(|| "invalid image buffer".to_string())?;
        let dynimg = image::DynamicImage::ImageRgba8(img);
        let png = match original_png { Some(b) if !b.is_empty() => b, _ => encode_png(&dynimg)? };
        let thumb = dynimg.thumbnail(THUMB_SIDE, THUMB_SIDE);
        let thumb_png = encode_png(&thumb)?;
        let image_name = format!("images/{}.png", digest);
        let thumb_name = format!("thumbnails/{}.png", digest);
        let _ = fs::create_dir_all(self.dir.join("images"));
        let _ = fs::create_dir_all(self.dir.join("thumbnails"));
        fs::write(self.dir.join(&image_name), &png).map_err(|e| e.to_string())?;
        fs::write(self.dir.join(&thumb_name), &thumb_png).map_err(|e| e.to_string())?;
        let rec = ClipRecord {
            id: Uuid::new_v4().to_string(), kind: "image".into(), link: false, hash: hash.clone(),
            text: None, width: Some(width), height: Some(height), bytes: png.len() as u64,
            created_at: now_ms(), pinned: false, image_file: Some(image_name), thumb_file: Some(thumb_name),
        };
        let mut items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        items.retain(|r| r.hash != hash);
        items.insert(0, rec.clone());
        self.prune_locked(&mut items);
        self.save(&items);
        Ok(Some(rec))
    }

    pub fn delete(&self, id: &str) {
        let mut items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(pos) = items.iter().position(|r| r.id == id) {
            let rec = items.remove(pos);
            self.remove_files(&rec);
            self.save(&items);
        }
    }


    pub fn toggle_pin(&self, id: &str) -> bool {
        let mut items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(rec) = items.iter_mut().find(|r| r.id == id) {
            rec.pinned = !rec.pinned;
            let p = rec.pinned;
            self.save(&items);
            return p;
        }
        false
    }

    #[cfg(windows)]
    pub fn write_image(&self, id: &str) -> Result<(), String> {
        let rec = {
            let items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            items.iter().find(|r| r.id == id).cloned()
        }.ok_or_else(|| "记录不存在".to_string())?;
        let file = rec.image_file.ok_or_else(|| "图片文件缺失".to_string())?;
        let bytes = fs::read(self.dir.join(file)).map_err(|e| e.to_string())?;
        let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png).map_err(|e| e.to_string())?;
        let rgba = img.to_rgba8();
        let (w, h) = rgba.dimensions();
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        cb.set_image(arboard::ImageData { width: w as usize, height: h as usize, bytes: std::borrow::Cow::Borrowed(rgba.as_raw()) }).map_err(|e| e.to_string())?;
        drop(cb);
        self.mark_self_write();
        Ok(())
    }

    /// 剪贴板条目的扩展详情：纯文本、精简 HTML（带内联样式，可粘贴到 Word/邮件保留段落与列表）与图片原文件路径。
    pub fn detail(&self, id: &str) -> Result<ClipDetail, String> {
        let rec = {
            let items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            items.iter().find(|r| r.id == id).cloned()
        }.ok_or_else(|| "记录不存在".to_string())?;
        if rec.kind == "image" {
            let path = rec.image_file.as_ref().map(|f| self.dir.join(f).to_string_lossy().to_string());
            let thumb = rec.thumb_file.as_ref().and_then(|f| fs::read(self.dir.join(f)).ok())
                .map(|bytes| format!("data:image/png;base64,{}", B64.encode(bytes)));
            return Ok(ClipDetail { kind: "image".into(), text: None, html: None, image_path: path, width: rec.width, height: rec.height, bytes: rec.bytes, thumb });
        }
        let text = rec.text.clone().unwrap_or_default();
        let html = text_to_html(&text);
        Ok(ClipDetail { kind: "text".into(), text: Some(text), html: Some(html), image_path: None, width: None, height: None, bytes: rec.bytes, thumb: None })
    }

    /// 读取原图 full-size PNG，返回 data URL 供前端大图预览（按需读取，不随列表下发）。
    pub fn preview_data_url(&self, id: &str) -> Result<String, String> {
        let rec = {
            let items = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            items.iter().find(|r| r.id == id).cloned()
        }.ok_or_else(|| "记录不存在".to_string())?;
        if rec.kind != "image" { return Err("该记录不是图片".into()); }
        let file = rec.image_file.ok_or_else(|| "图片文件缺失".to_string())?;
        let bytes = fs::read(self.dir.join(file)).map_err(|_| "读取原图失败".to_string())?;
        if bytes.len() > 30 * 1024 * 1024 { return Err("图片过大，无法预览".into()); }
        Ok(format!("data:image/png;base64,{}", B64.encode(bytes)))
    }

    /// 记录一次由须弥自身发起的剪贴板写入：把当前剪贴板序号标记为内部序号，
    /// 监听线程据此跳过采集，避免应用内复制把历史项重新置顶或新增记录。
    pub fn mark_self_write(&self) {
        #[cfg(windows)]
        if let Some(seq) = clipboard_win::raw::seq_num() {
            let v = seq.get();
            if let Ok(mut g) = self.self_seq.lock() { *g = v; }
            if let Ok(mut g) = self.last_seq.lock() { *g = v; }
        }
    }

    /// 内部写纯文本：写系统剪贴板并标记为自身写入，不进入历史、不改变顺序。
    pub fn copy_text_suppressed(&self, text: &str) -> Result<(), String> {
        #[cfg(windows)]
        {
            {
                let _cb = clipboard_win::Clipboard::new_attempts(10).map_err(|e| format!("无法打开剪贴板：{}", e))?;
                clipboard_win::raw::empty().map_err(|e| e.to_string())?;
                clipboard_win::raw::set_string(text).map_err(|e| format!("写入剪贴板失败：{}", e))?;
            }
            self.mark_self_write();
            Ok(())
        }
        #[cfg(not(windows))]
        { let _ = text; Err("仅支持 Windows".into()) }
    }

    pub fn seed_legacy(&self, texts: Vec<String>) {
        let empty = { self.inner.lock().unwrap_or_else(|e| e.into_inner()).is_empty() };
        if !empty { return; }
        for t in texts.into_iter().rev() { let _ = self.add_text(&t); }
    }

    pub fn current_seq(&self) -> u32 {
        #[cfg(windows)] { clipboard_win::raw::seq_num().map(|n| n.get()).unwrap_or(0) }
        #[cfg(not(windows))] { 0 }
    }
    pub fn init_seq(&self) { let seq = self.current_seq(); if let Ok(mut g)=self.last_seq.lock(){ *g=seq; } }
    pub fn set_seq(&self, seq: u32) { if let Ok(mut g)=self.last_seq.lock(){ *g=seq; } }
    pub fn seq(&self) -> u32 { *self.last_seq.lock().unwrap_or_else(|e| e.into_inner()) }
}

fn encode_png(img: &image::DynamicImage) -> Result<Vec<u8>, String> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    img.write_to(&mut cursor, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok(cursor.into_inner())
}

#[tauri::command]
pub fn clipboard_list(mgr: tauri::State<'_, ClipManager>) -> Vec<ClipDto> { mgr.list() }
#[tauri::command]
pub fn clipboard_delete(mgr: tauri::State<'_, ClipManager>, id: String) { mgr.delete(&id); }
#[tauri::command]
pub fn clipboard_toggle_pin(mgr: tauri::State<'_, ClipManager>, id: String) -> bool { mgr.toggle_pin(&id) }
#[tauri::command]
pub fn clipboard_write_image(mgr: tauri::State<'_, ClipManager>, id: String) -> Result<(), String> {
    #[cfg(windows)] { mgr.write_image(&id) }
    #[cfg(not(windows))] { let _ = (mgr, id); Err("仅支持 Windows".into()) }
}
#[tauri::command]
pub fn clipboard_seed_legacy(mgr: tauri::State<'_, ClipManager>, texts: Vec<String>) { mgr.seed_legacy(texts); }

/// 向系统剪贴板写入纯文本 + HTML 两种格式（用于“粘贴为纯文本/富文本”），不触发新一轮历史记录。
#[tauri::command]
pub fn clipboard_write_rich(mgr: tauri::State<'_, ClipManager>, html: String, text: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use clipboard_win::formats::Html;
        {
            let _cb = clipboard_win::Clipboard::new_attempts(10).map_err(|e| format!("无法打开剪贴板：{}", e))?;
            // 统一用 raw 级 API：NoClear 的 set_string/HTML 不会清空已写入的格式；打开剪贴板后只 Empty 一次。
            clipboard_win::raw::empty().map_err(|e| e.to_string())?;
            clipboard_win::raw::set_string(&text).map_err(|e| format!("写入纯文本失败：{}", e))?;
            if !html.trim().is_empty() {
                let fmt = Html::new().ok_or_else(|| "当前系统不支持 HTML 剪贴板格式".to_string())?;
                // 直接写入 "HTML Format"：不走 Clipboard 的自动 Empty，保留已写入的纯文本格式。
                clipboard_win::raw::set_html(fmt.code(), &html).map_err(|e| format!("写入 HTML 剪贴板失败：{}", e))?;
            }
        }
        mgr.mark_self_write();
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = (mgr, html, text); Err("仅支持 Windows".into()) }
}
/// 把剪贴板历史中的文本写回系统剪贴板并自动发送 Ctrl+V 粘贴到当前前台窗口（微信/Word/浏览器等）。
#[tauri::command]
pub fn clipboard_paste_text(mgr: tauri::State<'_, ClipManager>, text: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        {
            let _cb = clipboard_win::Clipboard::new_attempts(10).map_err(|e| format!("无法打开剪贴板：{}", e))?;
            clipboard_win::raw::empty().map_err(|e| e.to_string())?;
            clipboard_win::raw::set_string(&text).map_err(|e| e.to_string())?;
        }
        mgr.mark_self_write();
        send_paste_keystroke();
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = (mgr, text); Err("仅支持 Windows".into()) }
}

#[cfg(windows)]
fn send_paste_keystroke() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY};
    unsafe {
        // 先抬起可能仍按着的修饰键，避免 Ctrl 被粘滞组合。
        for vk in [0x5Du8, 0xA4u8, 0xA5u8, 0xA2u8, 0xA3u8, 0x5Bu8, 0x5Cu8] {
            keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
        }
        std::thread::sleep(Duration::from_millis(40));
        keybd_event(0x11, 0, KEYBD_EVENT_FLAGS(0), 0);
        std::thread::sleep(Duration::from_millis(35));
        keybd_event(0x56, 0, KEYBD_EVENT_FLAGS(0), 0);
        std::thread::sleep(Duration::from_millis(45));
        keybd_event(0x56, 0, KEYEVENTF_KEYUP, 0);
        std::thread::sleep(Duration::from_millis(25));
        keybd_event(0x11, 0, KEYEVENTF_KEYUP, 0);
    }
    let _ = VIRTUAL_KEY(0);
}

/// 工具/界面内部复制文本（snippet、复制结果等）：写入系统剪贴板并抑制历史采集。
pub fn copy_text_to_clipboard(mgr: &ClipManager, text: &str) -> Result<(), String> {
    mgr.copy_text_suppressed(text)
}

#[tauri::command]
pub fn clipboard_write_text(mgr: tauri::State<'_, ClipManager>, text: String) -> Result<(), String> {
    mgr.copy_text_suppressed(&text)
}


#[tauri::command]
pub fn clipboard_preview_image(mgr: tauri::State<'_, ClipManager>, id: String) -> Result<String, String> {
    mgr.preview_data_url(&id)
}

#[tauri::command]
pub fn clipboard_detail(mgr: tauri::State<'_, ClipManager>, id: String) -> Result<ClipDetail, String> {
    mgr.detail(&id)
}

#[cfg(windows)]
mod winclip {
    use super::*;
    use clipboard_win::{formats, raw};
    use image::{codecs::bmp::BmpDecoder, DynamicImage};
    use std::io::Cursor;

    struct OpenGuard;
    impl OpenGuard {
        fn acquire() -> Result<Self, String> {
            for _ in 0..8 {
                if raw::open().is_ok() { return Ok(OpenGuard); }
                std::thread::sleep(Duration::from_millis(15));
            }
            Err("clipboard busy".into())
        }
    }
    impl Drop for OpenGuard { fn drop(&mut self) { let _ = raw::close(); } }

    pub enum ImageRead { Got { rgba: Vec<u8>, width: u32, height: u32, png: Option<Vec<u8>> }, Empty, Busy }

    fn decode_png(bytes: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
        let img = image::load_from_memory_with_format(bytes, image::ImageFormat::Png).ok()?;
        let rgba = img.to_rgba8();
        let (w, h) = rgba.dimensions();
        Some((rgba.into_raw(), w, h))
    }
    fn decode_dib(data: &[u8], without_file_header: bool) -> Option<(Vec<u8>, u32, u32)> {
        let cursor = Cursor::new(data.to_vec());
        let decoder = if without_file_header { BmpDecoder::new_without_file_header(cursor).ok()? } else { BmpDecoder::new(cursor).ok()? };
        let img = DynamicImage::from_decoder(decoder).ok()?;
        let rgba = img.to_rgba8();
        let (w, h) = rgba.dimensions();
        Some((rgba.into_raw(), w, h))
    }

    pub fn read_image() -> ImageRead {
        let png_id = raw::register_format("PNG").map(|n| n.get());
        let png_avail = png_id.map(raw::is_format_avail).unwrap_or(false);
        let dibv5 = raw::is_format_avail(formats::CF_DIBV5);
        let dib = raw::is_format_avail(formats::CF_DIB);
        let hbmp = raw::is_format_avail(formats::CF_BITMAP);
        if !png_avail && !dibv5 && !dib && !hbmp { return ImageRead::Empty; }
        let guard = match OpenGuard::acquire() { Ok(g) => g, Err(_) => return ImageRead::Busy };
        let mut out = ImageRead::Empty;
        if png_avail {
            if let Some(id) = png_id {
                let mut data = Vec::new();
                if raw::get_vec(id, &mut data).is_ok() {
                    if let Some((rgba, w, h)) = decode_png(&data) {
                        out = ImageRead::Got { rgba, width: w, height: h, png: Some(data) };
                    }
                }
            }
        }
        if matches!(out, ImageRead::Empty) && dibv5 {
            let mut data = Vec::new();
            if raw::get_vec(formats::CF_DIBV5, &mut data).is_ok() {
                if let Some((rgba, w, h)) = decode_dib(&data, true) { out = ImageRead::Got { rgba, width: w, height: h, png: None }; }
            }
        }
        if matches!(out, ImageRead::Empty) && dib {
            let mut data = Vec::new();
            if raw::get_vec(formats::CF_DIB, &mut data).is_ok() {
                if let Some((rgba, w, h)) = decode_dib(&data, true) { out = ImageRead::Got { rgba, width: w, height: h, png: None }; }
            }
        }
        if matches!(out, ImageRead::Empty) && hbmp {
            let mut data = Vec::new();
            if raw::get_bitmap(&mut data).is_ok() {
                if let Some((rgba, w, h)) = decode_dib(&data, false) { out = ImageRead::Got { rgba, width: w, height: h, png: None }; }
            }
        }
        drop(guard);
        out
    }
}

pub fn start_monitor(app: tauri::AppHandle, mgr: ClipManager) {
    #[cfg(windows)]
    std::thread::Builder::new().name("sumeru-clipboard".into()).spawn(move || {
        use clipboard_win::{formats, raw};
        let mut cb: Option<arboard::Clipboard> = arboard::Clipboard::new().ok();
        mgr.init_seq();
        loop {
            std::thread::sleep(Duration::from_millis(320));
            let seq = mgr.current_seq();
            if seq == 0 || seq == mgr.seq() { continue; }
        // 只跳过与应用自身写入序号完全相同的这一次变化；之后外部写入即使序号更大也要采集。
            if let Ok(self_s) = mgr.self_seq.lock() { if *self_s != 0 && *self_s == seq { mgr.set_seq(seq); continue; } }
            if cb.is_none() { cb = arboard::Clipboard::new().ok(); }
            let text_avail = raw::is_format_avail(formats::CF_UNICODETEXT);
            let mut busy = false;
            let mut done = false;
            if text_avail {
                if let Some(clip) = cb.as_mut() {
                    match clip.get_text() {
                        Ok(text) => {
                            if !text.trim().is_empty() {
                                if mgr.add_text(&text).is_some() { let _ = app.emit("sumeru://clipboard-changed", ()); }
                            }
                            done = true;
                        }
                        Err(arboard::Error::ClipboardOccupied) => busy = true,
                        Err(_) => { done = true; }
                    }
                }
            }
            if !done && !busy {
                match winclip::read_image() {
                    winclip::ImageRead::Got { rgba, width, height, png } => {
                        match mgr.add_image_capture(rgba, width, height, png) {
                            Ok(Some(_)) => { let _ = app.emit("sumeru://clipboard-changed", ()); }
                            _ => {}
                        }
                    }
                    winclip::ImageRead::Busy => { busy = true; }
                    winclip::ImageRead::Empty => {}
                }
            }
            if !busy { mgr.set_seq(seq); }
        }
    }).ok();
    #[cfg(not(windows))]
    { let _ = (app, mgr); }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn mgr() -> (ClipManager, PathBuf) {
        let dir = std::env::temp_dir().join(format!("sumeru-clip-test-{}", Uuid::new_v4()));
        (ClipManager::with_dir(dir.clone()), dir)
    }
    #[test]
    fn text_dedupe_moves_to_front_and_persists() {
        let (m, dir) = mgr();
        let a = m.add_text("hello").unwrap();
        let b = m.add_text("world").unwrap();
        assert_eq!(m.list().len(), 2);
        assert_eq!(m.list()[0].rec.text.as_deref(), Some("world"));
        let again = m.add_text("hello").unwrap();
        assert_eq!(again.id, a.id);
        assert_eq!(m.list().len(), 2);
        assert_eq!(m.list()[0].rec.text.as_deref(), Some("hello"));
        let reloaded = ClipManager::with_dir(dir.clone());
        assert_eq!(reloaded.list().len(), 2);
        assert_ne!(a.id, b.id);
        let _ = fs::remove_dir_all(dir);
    }
    #[test]
    fn url_detection_and_empty_skip() {
        let (m, dir) = mgr();
        assert!(m.add_text("   ").is_none());
        let r = m.add_text("https://example.com/x?q=1").unwrap();
        assert!(r.link);
        let plain = m.add_text("hello https://example.com").unwrap();
        assert!(!plain.link);
        let _ = fs::remove_dir_all(dir);
    }
    #[test]
    fn pin_delete_and_image_files() {
        let (m, dir) = mgr();
        let t1 = m.add_text("one").unwrap();
        let t2 = m.add_text("two").unwrap();
        assert!(m.toggle_pin(&t1.id));
        m.delete(&t2.id);
        assert_eq!(m.list().len(), 1);
        assert_eq!(m.list()[0].rec.id, t1.id);
        let rgba = vec![255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
        let img = m.add_image_capture(rgba.clone(), 2, 2, None).unwrap().unwrap();
        assert_eq!(img.kind, "image");
        assert!(m.dir.join(img.image_file.as_ref().unwrap()).exists());
        assert!(m.dir.join(img.thumb_file.as_ref().unwrap()).exists());
        let list = m.list();
        assert_eq!(list.len(), 2);
        let dto = list.iter().find(|d| d.rec.id == img.id).unwrap();
        assert!(dto.thumb.as_deref().unwrap_or("").starts_with("data:image/png;base64,"));
        // 同像素去重
        let dup = m.add_image_capture(rgba, 2, 2, None).unwrap().unwrap();
        assert_eq!(dup.id, img.id);
        assert_eq!(m.list().iter().filter(|d| d.rec.kind == "image").count(), 1);
        m.delete(&img.id);
        assert!(!m.dir.join(img.image_file.as_ref().unwrap()).exists());
        assert_eq!(m.list().len(), 1);
        let _ = fs::remove_dir_all(dir);
    }
    #[test]
    fn text_to_html_escapes_and_structures() {
        let html = text_to_html("标题\n\n- 甲 <b>\n- 乙 `x<1`\n\n1. 第一\n2. 第二\n\n普通段落");
        assert!(html.contains("<p style="), "{}", html);
        assert!(html.contains("<ul style="), "{}", html);
        assert!(html.contains("<ol style="), "{}", html);
        assert!(html.contains("&lt;b&gt;"), "{}", html);
        assert!(!html.contains("<b>"), "{}", html);
        assert!(html.contains("<code style="), "{}", html);
        assert!(html.contains("x&lt;1"), "{}", html);
        assert!(html.contains("<li style="), "{}", html);
    }
    #[test]
    fn detail_returns_text_and_html() {
        let (m, _dir) = mgr();
        let rec = m.add_text("hello <world>\n- item").unwrap();
        let d = m.detail(&rec.id).unwrap();
        assert_eq!(d.kind, "text");
        assert_eq!(d.text.as_deref(), Some("hello <world>\n- item"));
        let html = d.html.unwrap();
        assert!(html.contains("&lt;world&gt;"));
        assert!(html.contains("<li style="));
    }
}
