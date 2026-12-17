use std::fs;
use std::path::PathBuf;
use crate::models::ToolEntry;

pub fn data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("SUMERU_DATA_DIR") {
        if !custom.trim().is_empty() { return PathBuf::from(custom); }
    }
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("sumeru")
}

pub fn data_file() -> PathBuf { data_dir().join("tools.json") }

pub fn load_tools() -> Vec<ToolEntry> {
    let path = data_file();
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

pub fn save_tools(tools: &[ToolEntry]) -> std::io::Result<()> {
    let path = data_file();
    if let Some(parent) = path.parent() { fs::create_dir_all(parent)?; }
    let text = serde_json::to_string_pretty(tools).unwrap_or_else(|_| "[]".into());
    fs::write(path, text)
}