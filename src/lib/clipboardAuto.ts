// 剪贴板历史的 UI 状态：Tauri 下由 Rust 原生线程采集，浏览器调试时退回 localStorage。
import { useCallback, useEffect, useState } from 'react';
import {
  clipDelete, clipDetail, clipList, clipPreviewImage, clipSeedLegacy, clipTogglePin, clipWriteImage, clipPasteToActiveWindow,
  isTauriEnv, onClipboardChanged, writeClipboardRich, writeClipboardText , type ClipDetail,
  type ClipRecord,
} from './tauriApi';

export type { ClipRecord };

const LEGACY_CLIP_KEY = 'sumeru.clipboard.v1';

function loadLegacy(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LEGACY_CLIP_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

export async function startClipboardAuto(): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const legacy = loadLegacy();
    if (!legacy.length) return;
    const existing = await clipList();
    if (existing.length === 0) await clipSeedLegacy(legacy);
    localStorage.removeItem(LEGACY_CLIP_KEY);
  } catch { /* 迁移失败不影响主流程 */ }
}

export function useClipboardHistory() {
  const [items, setItems] = useState<ClipRecord[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(isTauriEnv());

  const refresh = useCallback(async () => {
    if (!isTauriEnv()) {
      const legacy = loadLegacy().map((text, i) => ({
        id: `legacy-${i}`, kind: 'text' as const, text, createdAt: Date.now() - i * 1000,
        link: /^https?:\/\/\S+$/i.test(text), bytes: text.length,
      }));
      setItems(legacy); setLoading(false);
      return;
    }
    try {
      const next = await clipList();
      setItems(next); setLoading(false); setStatus('');
    } catch { setStatus('剪贴板历史读取失败'); setLoading(false); }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let un: (() => void) | undefined;
    let alive = true;
    void onClipboardChanged(() => { void refresh(); }).then((fn) => {
      if (alive) un = fn; else fn();
    });
    return () => { alive = false; un?.(); };
  }, [refresh]);

  const copyText = useCallback(async (text: string) => {
    try { await writeClipboardText(text); setStatus('已复制文本到剪贴板'); }
    catch { setStatus('复制失败'); }
  }, []);

  const copyImage = useCallback(async (id: string) => {
    try { await clipWriteImage(id); setStatus('已复制图片到剪贴板'); }
    catch { setStatus('复制图片失败'); }
  }, []);

  const remove = useCallback(async (id: string) => {
    await clipDelete(id);
    setItems((cur) => cur.filter((c) => c.id !== id));
  }, []);

  const togglePin = useCallback(async (id: string) => {
    await clipTogglePin(id);
    await refresh();
  }, [refresh]);


  const previewImage = useCallback(async (id: string): Promise<string> => clipPreviewImage(id), []);
  const detail = useCallback(async (id: string): Promise<ClipDetail> => clipDetail(id), []);
  const copyRich = useCallback(async (html: string, plain: string) => {
    try { await writeClipboardRich(html, plain); setStatus('已复制富文本（保留段落与列表）'); }
    catch (e) { setStatus('复制富文本失败：' + (e instanceof Error ? e.message : String(e))); }
  }, []);
  const pasteText = useCallback(async (text: string, html?: string) => {
    try {
      if (html) { await writeClipboardRich(html, text); await new Promise((r) => setTimeout(r, 120)); }
      await clipPasteToActiveWindow(text);
      setStatus('已粘贴到当前窗口');
    } catch (e) { setStatus('粘贴失败：' + (e instanceof Error ? e.message : String(e))); }
  }, []);

  return { items, status: status || '', loading, refresh, copyText, copyImage, remove, togglePin, previewImage, detail, copyRich, pasteText, setStatus };
}
