import type { ToolEntry } from '../types';

const isTauri = () => typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI_INVOKE__' in window);

const LS_KEY = 'sumeru.tools.v1';

function lsLoad(): ToolEntry[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') as ToolEntry[]; }
  catch { return []; }
}
function lsSave(tools: ToolEntry[]) { localStorage.setItem(LS_KEY, JSON.stringify(tools)); }

export const isTauriEnv = isTauri;

export interface ClipRecord {
  id: string; kind: 'text' | 'image'; link?: boolean; hash?: string; text?: string;
  width?: number; height?: number; bytes?: number; createdAt?: number; pinned?: boolean;
  thumb?: string;
}

export async function clipList(): Promise<ClipRecord[]> {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ClipRecord[]>('clipboard_list');
}
export async function clipDelete(id: string): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('clipboard_delete', { id });
}
export async function clipTogglePin(id: string): Promise<boolean> {
  if (!isTauri()) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('clipboard_toggle_pin', { id });
}
export async function clipWriteImage(id: string): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('clipboard_write_image', { id });
}
export async function clipPreviewImage(id: string): Promise<string> {
  if (!isTauri()) throw new Error('仅桌面端支持图片预览');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('clipboard_preview_image', { id });
}
export async function clipSeedLegacy(texts: string[]): Promise<void> {
  if (!isTauri() || !texts.length) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('clipboard_seed_legacy', { texts });
}
export interface ClipDetail {
  kind: 'text' | 'image';
  text?: string;
  html?: string;
  imagePath?: string;
  width?: number;
  height?: number;
  bytes?: number;
  thumb?: string;
}
export async function clipDetail(id: string): Promise<ClipDetail> {
  if (!isTauri()) throw new Error('仅桌面端支持查看详情');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ClipDetail>('clipboard_detail', { id });
}
/** 同时写入纯文本与 HTML 到系统剪贴板。 */
export async function writeClipboardRich(html: string, text: string): Promise<void> {
  if (!isTauriEnv()) throw new Error('仅桌面端支持');
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('clipboard_write_rich', { html, text });
}
/** 写回文本并向前台窗口发送 Ctrl+V。 */
export async function clipPasteToActiveWindow(text: string): Promise<void> {
  if (!isTauriEnv()) throw new Error('仅桌面端支持');
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('clipboard_paste_text', { text });
}
export async function onClipboardChanged(cb: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen('sumeru://clipboard-changed', () => cb());
}
interface DropCandidate { name: string; type: 'app'|'file'|'url'|'command'|'snippet'; target: string; args?: string; source?: string; }
export async function resolveDroppedPaths(paths: string[]): Promise<DropCandidate[]> {
  if (!isTauri()) return paths.map((p) => ({ name: p.split(/[\/\\]/).pop() || p, type: /\.exe$/i.test(p) ? 'app' : 'file', target: p }));
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DropCandidate[]>('resolve_dropped_paths', { paths });
}
export async function pickFiles(): Promise<string[]> {
  if (!isTauri()) return [];
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ multiple: true, title: '选择要注册的程序、快捷方式或文件', filters: [{ name: '程序与快捷方式', extensions: ['exe','lnk','url','bat','cmd','msi','com','appref-ms'] }, { name: '所有文件', extensions: ['*'] }] });
  if (!r) return [];
  return Array.isArray(r) ? r : [r];
}
export async function onFileDrop(cb: (paths: string[]) => void, onEnter?: () => void, onLeave?: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload as { type: string; paths?: string[] };
    if (p.type === 'enter') onEnter?.();
    else if (p.type === 'leave') onLeave?.();
    else if (p.type === 'drop' && p.paths?.length) cb(p.paths);
  });
}
export async function loadTools(): Promise<ToolEntry[]> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ToolEntry[]>('list_tools');
  }
  return lsLoad();
}
export async function saveTools(tools: ToolEntry[]): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('save_all_tools', { tools });
    return;
  }
  lsSave(tools);
}
export async function launchToolRemote(entry: ToolEntry): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('launch_tool', {
      name: entry.name, kind: entry.type, target: entry.target, args: entry.args ?? null,
    });
  } else {
    // 浏览器调试：片段走剪贴板，其它只打日志
    if (entry.type === 'snippet') await navigator.clipboard?.writeText(entry.target).catch(() => {});
    else console.info('[Sumeru] would launch', entry.type, entry.target);
  }
}
export async function hideWindow(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('hide_window');
}
export async function onOpenTab(cb: (mode: string) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<string>('sumeru://open-tab', (event) => cb(typeof event.payload === 'string' ? event.payload : ''));
}
export async function onOpenShortcut(cb: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const un = await listen('sumeru://open', () => cb());
  return un;
}
export async function registerHotkey(acc: string): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('register_hotkey', { accelerator: acc });
}
export async function hotkeyStatus(): Promise<{ show: string; escape: boolean }> {
  if (!isTauri()) return { show: '', escape: false };
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('hotkey_status');
}
export async function unregisterHotkey(acc: string): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('unregister_hotkey', { accelerator: acc });
}
export async function writeClipboardText(text: string): Promise<void> {
  if (isTauri()) {
    // 原生写入并标记为内部写入，监听线程会跳过它。
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('clipboard_write_text', { text });
    return;
  }
  await navigator.clipboard?.writeText(text);
}
export interface HotkeyProbe {
  key: string;
  status: 'free' | 'occupied' | 'system' | 'self' | 'invalid';
  owner?: string;
  note?: string;
  advisory?: string;
  ownerApp?: number;
  ownerName?: string;
  ownerProcess?: string;
  ownerPath?: string;
}
export async function probeHotkeys(candidates: string[]): Promise<HotkeyProbe[]> {
  if (!isTauri()) {
    return candidates.map((key) => ({ key, status: 'free' as const, advisory: undefined }));
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<HotkeyProbe[]>('probe_hotkeys', { candidates });
}
export async function setPanelHotkey(accelerator: string): Promise<string> {
  if (!isTauri()) return accelerator;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('set_panel_hotkey', { accelerator });
}
interface OwnerHit {
  pid: number;
  process: string;
  name: string;
  path?: string;
  title?: string;
  hwnd: number;
}
export interface OwnerWatchStatus {
  state: 'idle' | 'watching' | 'found' | 'timeout';
  hit?: OwnerHit;
  remainingMs: number;
  message?: string;
}
export async function ownerWatchStart(seconds = 12): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('owner_watch_start', { seconds });
}
export async function ownerWatchAutoStart(accelerator: string, seconds = 4): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('owner_watch_start_auto', { accelerator, seconds });
}
export async function ownerWatchStatus(): Promise<OwnerWatchStatus> {
  if (!isTauri()) return { state: 'idle', remainingMs: 0 };
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<OwnerWatchStatus>('owner_watch_status');
}
export async function ownerWatchCancel(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('owner_watch_cancel');
}
export async function startWindowDrag(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startDragging();
}

/** 弹出原生保存对话框，把文本写入用户选择的位置；取消返回 null。 */
export async function saveJsonViaDialog(defaultName: string, contents: string): Promise<string | null> {
  if (!isTauri()) return null;
  const [{ save }, { invoke }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/api/core')]);
  const target = await save({ title: '导出工具配置', defaultPath: defaultName, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (!target) return null;
  await invoke('write_export_file', { path: target, contents });
  return target;
}
/** 弹出原生打开对话框，返回文件内容；取消返回 null。 */
export async function openJsonViaDialog(): Promise<string | null> {
  if (!isTauri()) return null;
  const [{ open }, { invoke }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/api/core')]);
  const target = await open({ title: '导入工具配置', multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (!target || Array.isArray(target)) return null;
  return invoke<string>('read_export_file', { path: target });
}
