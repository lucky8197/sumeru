use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ToolType {
    App, File, Url, Command, Snippet
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToolEntry {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: ToolType,
    pub target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<String>,
    #[serde(default)]
    pub alias: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinyin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinyin_initials: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hotkey: Option<String>,
    #[serde(default)]
    pub use_count: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_used: Option<u64>,
    pub created_at: u64,
    pub enabled: bool,
    #[serde(default)]
    pub confirm_before_run: bool,
}

impl ToolEntry {
    /// 构造启动命令：(program, args)。纯函数，便于自动测试。
    pub fn launch_spec(&self) -> (String, Vec<String>) {
        #[cfg(target_os = "windows")]
        {
            let ext = std::path::Path::new(&self.target).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            match self.kind {
                ToolType::App | ToolType::File => {
                    if ext == "lnk" || ext == "url" {
                        return ("explorer".into(), vec![self.target.clone()]);
                    }
                    let mut args = Vec::new();
                    if let Some(a) = &self.args { args.push(a.clone()); }
                    (self.target.clone(), args)
                }
                ToolType::Url => {
                    let mut args = Vec::new();
                    if let Some(a) = &self.args { args.push(a.clone()); }
                    ("rundll32".into(), vec!["url.dll,FileProtocolHandler".into(), self.target.clone()].into_iter().chain(args).collect())
                }
                ToolType::Command => ("cmd".into(), vec!["/C".into(), self.target.clone()]),
                ToolType::Snippet => ("".into(), vec![self.target.clone()]),
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            match self.kind {
                ToolType::App | ToolType::File => {
                    let mut args = Vec::new();
                    if let Some(a) = &self.args { args.push(a.clone()); }
                    (self.target.clone(), args)
                }
                ToolType::Url => ("xdg-open".into(), vec![self.target.clone()]),
                ToolType::Command => ("sh".into(), vec!["-c".into(), self.target.clone()]),
                ToolType::Snippet => ("".into(), vec![self.target.clone()]),
            }
        }
    }
}
