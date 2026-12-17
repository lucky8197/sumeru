<div align="center">

# 须弥 Sumeru

轻量、本地的 Windows 效率面板 — 全局热键唤起，工具搜索即启动，剪贴板历史、热键冲突诊断一站搞定。

![platform](https://img.shields.io/badge/platform-Windows-0078D6?style=flat-square)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square)
![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-green?style=flat-square)

</div>

---

## 特性

| 模块 | 说明 |
| --- | --- |
| **工具启动** | 拖入 `.exe` / `.lnk` / 文件注册，支持搜索（名称 / 拼音首字母 / 别名 / 使用频率）、自然语言口令（如「打开微信」）、分组前缀 `w ` 工作 / `d ` 开发 / `l ` 生活、为每个工具绑定全局快捷键 |
| **剪贴板历史** | Rust 原生线程采集文本与图片（保留原图、缩略图与内容去重），支持筛选、关键字搜索高亮、固定、删除、图片大图预览、复制纯文本 / 保留格式的富文本、直接粘贴到当前前台窗口、收藏为文本片段 |
| **文本工具** | 转大写 / 小写 / 首字母大写、压缩空格、JSON 美化、时间戳转时间、全角半角互转、驼峰 / 下划线 / 短横线命名 |
| **取色** | 调用系统取色器吸取屏幕颜色并自动复制色值 |
| **热键体检** | 探测一组预设组合的占用状态；对带修饰键的被占用热键可自动模拟按下并观察哪个应用弹出窗口来定位归属，自动识别后恢复被触发的窗口并把焦点交还须弥；支持自定义面板唤起键（如 `F8` 等单键） |
| **系统集成** | 常驻系统托盘（左键切换面板、右键菜单）、无边框可拖动窗口、关闭按钮隐藏到托盘、深浅主题切换 |

所有数据均保存在本机（`%APPDATA%\sumeru`），不登录、不联网、不上传。

## 截图

![工具页](docs/screenshots/tools.png)

![剪贴板页](docs/screenshots/clipboard.png)

![热键页](docs/screenshots/hotkeys.png)

## 快速开始

### 环境要求

- Windows 10 / 11（x64）
- [Rust](https://rustup.rs/)（stable）
- [Node.js](https://nodejs.org/) 18+ 与 [pnpm](https://pnpm.io/)
- WebView2 运行时（Windows 11 自带；Windows 10 通常已随 Edge 安装）

### 本地开发

```bash
pnpm install
pnpm exec tauri dev
```

也可以双击项目根目录的 `开发调试.bat`（需要 `pnpm` 已在 PATH 中）。

### 构建与打包

```bash
pnpm exec tauri build
```

产物位于 `src-tauri/target/release/`：可执行文件 `sumeru.exe` 与 NSIS 安装包。

### 测试

```bash
pnpm test                      # 前端单元测试（Vitest）
cargo test --manifest-path src-tauri/Cargo.toml   # Rust 单元测试
```

## 使用说明

- 默认面板唤起键为 `Ctrl+Alt+Space`，可在「热键」页改为 `F8` 等单键或其它组合。
- 面板内：`↑` `↓` 选择工具，`Enter` 启动，`Esc` 隐藏。
- 剪贴板条目默认隐藏操作按钮，鼠标悬停时显示更多操作（复制全文 / 纯文本 / 富文本 / 粘贴 / 收藏为片段 / 展开预览）、固定与删除。
- 右上角 `×` 隐藏到系统托盘，面板仍可通过热键唤起。

## 已知限制

- **全局热键归属**：Windows 不公开 `RegisterHotKey` 的注册者，须弥通过「模拟按键 + 观察窗口变化」推断，属于尽力而为：后台静默响应、键盘钩子或需要管理员权限的程序可能识别不到。
- **热键体检预设**：仅覆盖常见易冲突组合，不是全量枚举。
- **自动识别的副作用**：模拟按下热键会触发对应应用；识别完成后会向被触发窗口投递 Esc 并隐藏/还原窗口，但个别应用仍可能有残留状态。
- **安装包未签名**：首次运行 Windows SmartScreen 可能提示，选择「更多信息 → 仍要运行」。

## 技术栈

- **前端**：React 18 + TypeScript + Vite + Zustand
- **后端**：Rust + Tauri 2（`tauri-plugin-global-shortcut`、`tauri-plugin-dialog`、`tauri-plugin-clipboard-manager`、`tauri-plugin-single-instance`、`clipboard-win`、`arboard`、`image` 等）
- **测试**：Vitest（前端）+ `cargo test`（Rust）

### 目录结构

```text
src/                     前端源码
  components/            页面与组件（工具、剪贴板、文本、取色、热键等）
  lib/                   纯函数工具、Tauri API 封装
  store/                 工具列表状态
src-tauri/               Rust 后端（剪贴板监听、全局热键、窗口与托盘、占用者定位）
tests/                   前端单元测试
scripts/make_icon.py     应用图标生成脚本（Pillow）
```

## 开源协议

MIT License。

